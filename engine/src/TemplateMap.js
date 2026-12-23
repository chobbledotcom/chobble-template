import { extname, relative } from "node:path";
import { debuglog } from "node:util";
import { BuildError, pendingContentPage } from "./Errors.js";
import TemplateCollection from "./TemplateCollection.js";
import { assertOutputPath } from "./TemplatePermalink.js";
import { fileKey } from "./Util/PathNormalizer.js";

const debug = debuglog("chobble:collections");

// These template URL filenames are allowed to exclude file extensions
const EXTENSIONLESS_URL_ALLOWLIST = [
  "/_redirects", // Netlify specific
  "/.htaccess", // Apache
  "/_headers", // Cloudflare
];

// Collection-dependent fields finish later, but failures in either phase
// belong to the same page and can be corrected while the watcher is running.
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

function shouldAddToCollection(member, page, entry, data) {
  return (
    member &&
    (page === entry.pages[0] || data.pagination?.addAllPagesToCollections)
  );
}

function collectEntryPages(entry, index, member) {
  const { data } = entry;
  const pages = [];
  for (const page of entry.pages) {
    if (shouldAddToCollection(member, page, entry, data)) index.add(page);
    pages.push(page);
  }
  return pages;
}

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

export async function preparePages(
  { collections, directories, stylesheet },
  entries,
  graph,
  selected,
  incremental,
) {
  const index = new TemplateCollection();
  const published = {};
  const deferred = [];
  const ordered = [];
  const context = { graph, index, published, deferred, selected, incremental };
  let refreshAll = false;

  async function publish(name) {
    try {
      published[name] = Object.hasOwn(collections, name)
        ? await collections[name](index)
        : index.getFilteredByTag(name);
    } catch (cause) {
      throw new BuildError(`Error building collection "${name}".`, cause);
    }
    debug("Collection: collections.%s size: %o", name, published[name]?.length);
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

async function renderPageBody(page, waiting) {
  try {
    const body = page.template.renderBody(page.data);
    page.templateContent = typeof body === "string" ? body : await body;
    return true;
  } catch (error) {
    const dependency = pendingContentPage(error);
    if (!dependency) throw error;
    if (!waiting.has(dependency)) waiting.set(dependency, []);
    waiting.get(dependency).push(page);
    return false;
  }
}

function wakeReaders(waiting, page, ready) {
  const readers = waiting.get(page);
  if (!readers) return;
  waiting.delete(page);
  for (const reader of readers) ready.push(reader);
}

async function renderBodies(ready) {
  // Body dependencies are discovered during rendering. Wake only the
  // readers of a completed page, including later pages of the same input.
  const waiting = new Map();
  for (const page of ready) {
    if (await renderPageBody(page, waiting)) {
      wakeReaders(waiting, page, ready);
    }
  }

  if (waiting.size) {
    const paths = Array.from(waiting.keys(), (page) => page.inputPath);
    throw new BuildError(
      `Unresolved circular reference in collection content: ${paths.join(", ")}.`,
    );
  }
}

function isAllowedExtensionless(url, data) {
  if (data.eleventyAllowMissingExtension) return true;
  return (
    typeof url === "string" &&
    EXTENSIONLESS_URL_ALLOWLIST.some((suffix) => url.endsWith(suffix))
  );
}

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

function validateOutputs(entries, stylesheet, outputDir) {
  const owners = new Map();
  if (stylesheet) {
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
