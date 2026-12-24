import { extname, relative } from "node:path";
import { debuglog } from "node:util";
import {
  BuildError,
  pendingContentPage,
  withBuildErrorAsync,
} from "#engine/errors.js";
import { paginationOf } from "#engine/pagination.js";
import TemplateCollection from "#engine/template-collection.js";
import { assertOutputPath } from "#engine/template-permalink.js";
import { getOrCreate } from "#engine/util/helpers.js";
import { fileKey } from "#engine/util/path-normalizer.js";

/**
 * Collection indexing, deferred computed evaluation, output collision checks,
 * and body rendering.
 * Collection-dependent fields finish after initial indexing, but failures in
 * either phase belong to the same page for watch-mode recovery.
 * An excluded page may still have its body read by a changed consumer.
 * An all-pages paginator must not see itself during pagination, yet its pages
 * can still belong to the final collection used by bodies.
 * Body dependencies are discovered during rendering, so readers wait in a map
 * until their dependency finishes (including later pages of the same input).
 * Overwrite checks inspect all inputs, including pages not yet visited.
 *
 * @typedef {import("#engine/template.js").default} Template
 * @typedef {import("#engine/template.js").TemplatePage} TemplatePage
 * @typedef {import("#engine/template.js").DeferredTask} DeferredTask
 * @typedef {import("#engine/template-config.js").RuntimeConfig} RuntimeConfig
 * @typedef {import("#engine/util/template-dep-graph.js").TemplateDepGraph} TemplateDepGraph
 * @typedef {{ inputPath: string, template: Template, data: Record<string, unknown>, pages: TemplatePage[] }} TemplateEntry
 * @typedef {{ graph: TemplateDepGraph, index: TemplateCollection, published: Record<string, unknown>, deferred: DeferredTask[], selected: Set<string> | null, incremental: boolean }} PrepareContext
 */

const debug = debuglog("chobble:collections");

const EXTENSIONLESS_URL_ALLOWLIST = [
  "/_redirects", // Netlify
  "/.htaccess", // Apache
  "/_headers", // Cloudflare
];

/** @type {() => Record<string, unknown>} */
const emptyPublished = () => ({});
/** @type {() => DeferredTask[]} */
const emptyDeferred = () => [];
/** @type {() => TemplatePage[]} */
const emptyTemplatePages = () => [];
/** @type {() => Set<TemplatePage>} */
const emptyOrderedPages = () => new Set();
/**
 * @param {Set<TemplatePage>} target
 * @param {Iterable<TemplatePage>} pages
 */
const addPages = (target, pages) => {
  for (const page of pages) target.add(page);
};
/** @type {() => Map<object, Set<TemplatePage>>} */
const emptyWaitingMap = () => new Map();
/** @type {() => Map<string, string>} */
const emptyOwnerMap = () => new Map();

/**
 * @template T
 * @param {string} inputPath
 * @param {Promise<T>} result
 * @returns {Promise<T>}
 */
function generate(inputPath, result) {
  return withBuildErrorAsync(
    `Error generating template page(s) for ${inputPath}.`,
    () => result,
  );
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
  for (const page of entry.pages) {
    if (shouldAddToCollection(member, page, entry, entry.data)) index.add(page);
  }
  return entry.pages;
}

/**
 * @param {TemplateEntry} entry
 * @param {PrepareContext} context
 */
async function prepareEntry(entry, context) {
  entry.data.collections = context.incremental
    ? context.graph.observeCollections(entry, context.published)
    : context.published;
  entry.pages = await generate(
    entry.inputPath,
    entry.template.getTemplates(entry.data, context.deferred),
  );
  for (const page of entry.pages) context.index.addPublished(page);
  const member = entry.data.eleventyExcludeFromCollections !== true;
  if (!member && context.selected && !context.selected.has(entry.inputPath)) {
    return { pages: emptyTemplatePages(), refreshAll: false };
  }
  return {
    pages: collectEntryPages(entry, context.index, member),
    refreshAll: member && Object.hasOwn(context.published, "all"),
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
  const published = emptyPublished();
  const deferred = emptyDeferred();
  const ordered = emptyOrderedPages();
  const context = { graph, index, published, deferred, selected, incremental };
  let refreshAll = false;

  /** @param {string} name */
  async function publishCollection(name) {
    published[name] = await withBuildErrorAsync(
      `Error building collection "${name}".`,
      async () =>
        Object.hasOwn(collections, name)
          ? collections[name](index)
          : index.getFilteredByTag(name),
    );
    const value = published[name];
    debug(
      "Collection: collections.%s size: %o",
      name,
      Array.isArray(value) ? value.length : undefined,
    );
  }

  for (const entry of graph.order(entries)) {
    if (typeof entry === "string") {
      await publishCollection(entry);
      continue;
    }
    const result = await prepareEntry(entry, context);
    if (result.refreshAll) refreshAll = true;
    addPages(ordered, result.pages);
  }
  if (refreshAll) await publishCollection("all");
  await Promise.all(
    deferred.map(({ inputPath, finish }) => generate(inputPath, finish())),
  );
  validateOutputs(entries, stylesheet, directories.output);
  await renderBodies(Array.from(ordered));
}

/**
 * @param {TemplatePage} page
 * @param {Map<object, Set<TemplatePage>>} waiting
 */
async function renderPageBody(page, waiting) {
  try {
    const body = page.template.renderBody(page.data);
    page.templateContent = typeof body === "string" ? body : await body;
    return true;
  } catch (error) {
    const dependency = pendingContentPage(error);
    if (!dependency) throw error;
    getOrCreate(waiting, dependency, emptyOrderedPages).add(page);
    return false;
  }
}

/**
 * @param {Map<object, Set<TemplatePage>>} waiting
 * @param {TemplatePage} page
 * @returns {TemplatePage[]}
 */
function takeReaders(waiting, page) {
  const readers = waiting.get(page);
  if (!readers) return [];
  waiting.delete(page);
  return Array.from(readers);
}

/** @param {TemplatePage[]} initial */
async function renderBodies(initial) {
  const waiting = emptyWaitingMap();
  let ready = initial;
  for (let i = 0; i < ready.length; i++) {
    if (await renderPageBody(ready[i], waiting)) {
      const woken = takeReaders(waiting, ready[i]);
      if (woken.length) ready = [...ready, ...woken];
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
  if (page.outputPath === false) return;
  const target = assertOutputPath(page.outputPath, outputDir, inputPath);
  assertNoOverwrite(entries, inputPath, page.outputPath, target);
  if (owners.has(target)) {
    throw new BuildError(
      `Output conflict: "${owners.get(target)}" and "${inputPath}" both write to "${page.outputPath}". Use distinct permalink values.`,
    );
  }
  owners.set(target, inputPath);
  if (
    extname(target).length < 2 &&
    !isAllowedExtensionless(page.url, page.data)
  ) {
    throw new BuildError(
      `The output "${page.outputPath}" for "${inputPath}" has no file extension. ` +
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
  const owners = emptyOwnerMap();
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
