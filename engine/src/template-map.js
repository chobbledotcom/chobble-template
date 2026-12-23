import { extname, relative } from "node:path";
import { debuglog } from "node:util";
import { BuildError, pendingContentPage } from "#engine/errors.js";
import { paginationOf } from "#engine/pagination.js";
import TemplateCollection from "#engine/template-collection.js";
import { assertOutputPath } from "#engine/template-permalink.js";
import { fileKey } from "#engine/util/path-normalizer.js";

const debug = debuglog("chobble:collections");

// These template URL filenames are allowed to exclude file extensions
const EXTENSIONLESS_URL_ALLOWLIST = [
  "/_redirects", // Netlify specific
  "/.htaccess", // Apache
  "/_headers", // Cloudflare
];

/**
 * @typedef {import("#engine/template.js").default} Template
 * @typedef {import("#engine/template.js").TemplatePage} TemplatePage
 * @typedef {import("#engine/template.js").DeferredTask} DeferredTask
 * @typedef {import("#engine/template-config.js").RuntimeConfig} RuntimeConfig
 * @typedef {import("#engine/util/template-dep-graph.js").TemplateDepGraph} TemplateDepGraph
 * @typedef {{ inputPath: string, template: Template, data: Record<string, unknown>, pages: TemplatePage[] }} TemplateEntry
 * @typedef {{ graph: TemplateDepGraph, index: TemplateCollection, published: Record<string, unknown>, deferred: DeferredTask[], selected: Set<string> | null, incremental: boolean }} PrepareContext
 */

// Collection-dependent fields finish later, but failures in either phase
// belong to the same page and can be corrected while the watcher is running.
/**
 * @template T
 * @param {string} inputPath
 * @param {Promise<T>} result
 * @returns {Promise<T>}
 */
async function generate(inputPath, result) {
  try {
    return await result;
  } catch (cause) {
    throw new BuildError(
      `Error generating template page(s) for ${inputPath}.`,
      cause,
    );
  }
}

/**
 * @param {boolean} member
 * @param {TemplatePage} page
 * @param {TemplateEntry} entry
 * @param {Record<string, unknown>} data
 */
function shouldAddToCollection(member, page, entry, data) {
  return (
    member &&
    (page === entry.pages[0] ||
      Boolean(paginationOf(data)?.addAllPagesToCollections))
  );
}

/**
 * @param {TemplateEntry} entry
 * @param {TemplateCollection} index
 * @param {boolean} member
 */
function collectEntryPages(entry, index, member) {
  const { data } = entry;
  /** @type {TemplatePage[]} */
  const pages = [];
  for (const page of entry.pages) {
    if (shouldAddToCollection(member, page, entry, data)) index.add(page);
    pages.push(page);
  }
  return pages;
}

/**
 * @param {TemplateEntry} entry
 * @param {PrepareContext} context
 */
async function prepareEntry(entry, context) {
  const { graph, index, published, deferred, selected, incremental } = context;
  const { data, template, inputPath } = entry;
  data.collections = incremental
    ? graph.observeCollections(entry, published)
    : published;
  entry.pages = await generate(
    inputPath,
    template.getTemplates(data, deferred),
  );
  for (const page of entry.pages) index.addPublished(page);
  const member = data.eleventyExcludeFromCollections !== true;
  // A changed consumer may read any member's body, even if the
  // member's own layout and output don't need rebuilding.
  if (!member && selected && !selected.has(inputPath)) {
    return { pages: [], refreshAll: false };
  }
  // An all-pages paginator must not see itself, but its pages
  // can still belong to the final collection used by bodies.
  return {
    pages: collectEntryPages(entry, index, member),
    refreshAll: member && Object.hasOwn(published, "all"),
  };
}

/**
 * @param {RuntimeConfig} config
 * @param {Map<string, TemplateEntry>} entries
 * @param {TemplateDepGraph} graph
 * @param {Set<string> | null} selected
 * @param {boolean} incremental
 */
export async function preparePages(
  { collections, directories, stylesheet },
  entries,
  graph,
  selected,
  incremental,
) {
  const index = new TemplateCollection();
  /** @type {Record<string, unknown>} */
  const published = {};
  /** @type {DeferredTask[]} */
  const deferred = [];
  /** @type {TemplatePage[]} */
  const ordered = [];
  const context = { graph, index, published, deferred, selected, incremental };
  let refreshAll = false;

  /** @param {string} name */
  async function publish(name) {
    try {
      published[name] = Object.hasOwn(collections, name)
        ? await collections[name](index)
        : index.getFilteredByTag(name);
    } catch (cause) {
      throw new BuildError(`Error building collection "${name}".`, cause);
    }
    const value = published[name];
    debug(
      "Collection: collections.%s size: %o",
      name,
      Array.isArray(value) ? value.length : undefined,
    );
  }

  for (const entry of graph.order(entries)) {
    if (typeof entry === "string") {
      await publish(entry);
      continue;
    }
    const result = await prepareEntry(entry, context);
    if (result.refreshAll) refreshAll = true;
    ordered.push(...result.pages);
  }
  if (refreshAll) await publish("all");
  await Promise.all(
    deferred.map(({ inputPath, finish }) => generate(inputPath, finish())),
  );
  validateOutputs(entries, stylesheet, directories.output);
  await renderBodies(ordered);
}

/**
 * @param {TemplatePage} page
 * @param {Map<object, TemplatePage[]>} waiting
 */
async function renderPageBody(page, waiting) {
  try {
    const body = page.template.renderBody(page.data);
    page.templateContent = typeof body === "string" ? body : await body;
    return true;
  } catch (error) {
    const dependency = pendingContentPage(error);
    if (!dependency) throw error;
    let readers = waiting.get(dependency);
    if (!readers) {
      readers = [];
      waiting.set(dependency, readers);
    }
    readers.push(page);
    return false;
  }
}

/**
 * @param {Map<object, TemplatePage[]>} waiting
 * @param {TemplatePage} page
 * @param {TemplatePage[]} ready
 */
function wakeReaders(waiting, page, ready) {
  const readers = waiting.get(page);
  if (!readers) return;
  waiting.delete(page);
  for (const reader of readers) ready.push(reader);
}

/** @param {TemplatePage[]} ready */
async function renderBodies(ready) {
  // Body dependencies are discovered during rendering. Wake only the
  // readers of a completed page, including later pages of the same input.
  /** @type {Map<object, TemplatePage[]>} */
  const waiting = new Map();
  for (const page of ready) {
    if (await renderPageBody(page, waiting)) {
      wakeReaders(waiting, page, ready);
    }
  }

  if (waiting.size) {
    const paths = Array.from(waiting.keys(), (page) =>
      "inputPath" in page ? String(page.inputPath) : "",
    );
    throw new BuildError(
      `Unresolved circular reference in collection content: ${paths.join(", ")}.`,
    );
  }
}

/**
 * @param {string | false} url
 * @param {Record<string, unknown>} data
 */
function isAllowedExtensionless(url, data) {
  if (data.eleventyAllowMissingExtension) return true;
  return (
    typeof url === "string" &&
    EXTENSIONLESS_URL_ALLOWLIST.some((suffix) => url.endsWith(suffix))
  );
}

/**
 * @param {Map<string, TemplateEntry>} entries
 * @param {string} inputPath
 * @param {string} outputPath
 * @param {string} target
 */
function assertNoOverwrite(entries, inputPath, outputPath, target) {
  const key = fileKey(relative(".", target));
  // Check all inputs, including pages that haven't been visited yet.
  if (!entries.has(outputPath) && !entries.has(key)) return;
  const existing = entries.has(outputPath) ? outputPath : key;
  const location =
    existing === inputPath ? "itself" : `an existing template at "${existing}"`;
  throw new BuildError(
    `The template at "${inputPath}" attempted to overwrite ${location}.`,
  );
}

/**
 * @param {TemplatePage} page
 * @param {string} inputPath
 * @param {Map<string, TemplateEntry>} entries
 * @param {Map<string, string>} owners
 * @param {string} outputDir
 */
function validatePageOutput(page, inputPath, entries, owners, outputDir) {
  const { outputPath, url, data } = page;
  if (outputPath === false) return;
  const target = assertOutputPath(outputPath, outputDir, inputPath);
  assertNoOverwrite(entries, inputPath, outputPath, target);
  if (owners.has(target)) {
    throw new BuildError(
      `Output conflict: "${owners.get(target)}" and "${inputPath}" both write to "${outputPath}". Use distinct permalink values.`,
    );
  }
  owners.set(target, inputPath);
  if (extname(target).length < 2 && !isAllowedExtensionless(url, data)) {
    throw new BuildError(
      `The output "${outputPath}" for "${inputPath}" has no file extension. ` +
        "Add an extension or a trailing slash to the permalink, or set eleventyAllowMissingExtension: true.",
    );
  }
}

/**
 * @param {Map<string, TemplateEntry>} entries
 * @param {RuntimeConfig["stylesheet"]} stylesheet
 * @param {string} outputDir
 */
function validateOutputs(entries, stylesheet, outputDir) {
  /** @type {Map<string, string>} */
  const owners = new Map();
  if (stylesheet?.inputPath && typeof stylesheet.outputPath === "string") {
    const target = assertOutputPath(
      stylesheet.outputPath,
      outputDir,
      stylesheet.inputPath,
    );
    owners.set(target, stylesheet.inputPath);
  }
  for (const { inputPath, pages } of entries.values()) {
    for (const page of pages) {
      validatePageOutput(page, inputPath, entries, owners, outputDir);
    }
  }
}
