import {
  parseFrontMatterData,
  splitFrontMatter,
} from "@chobble/engine/front-matter";
import { isScalar, parseDocument } from "yaml";
import {
  normalizePageTags,
  validPageTags,
} from "#engine/Data/CollectionNames.js";
import { getData, pathParts, setPageData } from "#engine/Data/DataPath.js";
import { isPlainObject, mergeData } from "#engine/Data/Merge.js";
import {
  checkBlocks,
  checkPageReferences,
  locateValues,
} from "#scripts/lib/liquid-blocks.js";
import { scalarOffset } from "#scripts/lib/liquid-scalar.js";

/**
 * @typedef {import("#scripts/lib/liquid-parts.js").Fragment} Fragment
 * @typedef {Record<string, unknown>} Fields
 * @typedef {import("#scripts/lib/liquid-blocks.js").Locations} Locations
 */

/** @param {string} content */
const hasLiquid = (content) => content.includes("{{") || content.includes("{%");

/** @param {unknown} node @returns {node is import("yaml").Scalar<string>} */
const isText = (node) => isScalar(node) && typeof node.value === "string";

/** Keep the original text nodes as the values returned by toJS. This lets
 * YAML handle aliases and merge precedence, then the engine handle override:
 * keys, without losing source ranges. JSON.stringify unwraps the scalars
 * again when emitting the page's TypeScript data literal.
 * @param {string} yaml @param {Locations} locations @param {boolean} [json] */
const contentData = (yaml, locations, json = false) => {
  const doc = parseDocument(yaml, {
    keepSourceTokens: true,
    merge: !json,
    uniqueKeys: !json,
  });
  if (doc.errors.length) throw doc.errors[0];
  locateValues(doc, locations);
  return doc.toJS();
};

/** Walk only effective values, never keys or shadowed defaults.
 * @param {string} yaml @param {boolean} block @param {unknown} root
 * @param {Fragment[]} fragments @param {string} [field] */
const collectStrings = (yaml, block, root, fragments, field) => {
  const seen = new Set();
  /** @param {unknown} node */
  const walk = (node) => {
    if (seen.has(node)) return;
    seen.add(node);
    if (isText(node) && hasLiquid(node.value)) {
      const offset = scalarOffset(node, yaml);
      fragments.push({ content: node.value, block, offset, field });
    }
    for (const child of childValues(node)) walk(child);
  };
  walk(root);
};

/** @param {unknown} node */
const childValues = (node) => {
  if (Array.isArray(node)) return node;
  return isPlainObject(node) ? Object.values(node) : [];
};

// Template.#addFields joins map keys before setData parses the path.
// Array elements are rendered together as one computed definition.
/** @param {Fields} root @param {string[]} [prefix]
 * @returns {{ key: string, source: string[], node: unknown }[]} */
const computedLeaves = (root, prefix = []) =>
  Object.entries(root).flatMap(([name, node]) => {
    const source = [...prefix, name];
    return isPlainObject(node)
      ? computedLeaves(node, source)
      : [{ key: source.join("."), source, node }];
  });

/** getData and setData prefer an existing literal page key, even if it
 * contains dots or brackets. Pagination writes into a copy of the page.
 * @param {Fields} data @param {string} key */
const pagePath = (data, key) =>
  Object.hasOwn(data, key) ? [key] : pathParts(key);

/** YAML scalars carry locations but aren't containers. Replace a scalar
 * ancestor before setPageData decides whether to create an array or a map.
 * @param {Record<string, any>} data @param {string[]} target */
const replacedPath = (data, target) => {
  let branch = data;
  for (let i = 0; i < target.length - 1; i++) {
    branch = branch?.[target[i]];
    if (!isScalar(branch)) continue;
    const ancestor = target.slice(0, i + 1);
    setPageData(data, ancestor, branch.value);
    return ancestor;
  }
  return target;
};

/** @param {string} yaml @param {Fields} data @param {boolean} renderPage
 * @param {Fragment[]} [fragments] */
const fieldFragments = (yaml, data, renderPage, fragments = []) => {
  const remaining = { blocks: data.blocks, permalink: data.permalink };
  const effective = { ...data };
  const definitions =
    renderPage && isPlainObject(data.eleventyComputed)
      ? computedLeaves(data.eleventyComputed)
      : [];
  const computed = definitions.map(({ key, source, node }) => {
    collectStrings(yaml, false, node, fragments, key);
    const target = pagePath(data, key);
    const replaced = replacedPath(effective, target);
    if (target[0] === "blocks") setPageData(effective, target, node);
    // Mask only the overwritten input, leaving sibling fields and any
    // other uses of the same YAML anchor in the original page intact.
    if (getData(remaining, replaced) !== undefined)
      setPageData(remaining, replaced, undefined);
    return { key, source, target };
  });
  if (remaining.blocks) collectStrings(yaml, true, remaining.blocks, fragments);
  if (renderPage && remaining.permalink)
    collectStrings(yaml, false, remaining.permalink, fragments);
  return { fragments, computed, effective, authored: remaining.blocks };
};

/** @param {Fields} data */
const paginationPaths = (data) => {
  if (!isPlainObject(data.pagination)) return;
  const { data: node, alias } = data.pagination;
  if (!isText(node) || !node.range) return;
  const [start, end] = node.range;
  return {
    source: pagePath(data, node.value),
    alias: isText(alias) && alias.value ? pagePath(data, alias.value) : [],
    start,
    length: end - start,
  };
};

/** @param {string} yaml @param {Locations} locations @returns {Fields} */
const standaloneData = (yaml, locations) => {
  const data = contentData(yaml, locations);
  if (Array.isArray(data)) return { blocks: data };
  return isPlainObject(data) ? mergeData({}, data) : {};
};

/** Use the engine's fence boundaries. Pad the opening fence so YAML token
 * ranges, including CRLFs and a possible BOM, are already file-relative.
 * @param {string} file @param {string} source @param {Locations} locations */
const splitContent = (file, source, locations) => {
  if (/\.ya?ml$/.test(file))
    return {
      yaml: source,
      content: "",
      data: standaloneData(source, locations),
    };
  const { header, content, language } = splitFrontMatter(source);
  if (header === undefined) return { yaml: "", content, data: {} };
  const yaml = " ".repeat(source.indexOf("\n")) + header;
  const fields = parseFrontMatterData(language, yaml, (text) =>
    contentData(text, locations),
  );
  // Only after strict JSON parsing, recover its scalar source ranges.
  const data =
    language === "json" ? contentData(yaml, locations, true) : fields;
  // Leave invalid nodes in place for source-located diagnostics.
  const tags = isScalar(data.tags) ? data.tags.value : data.tags;
  if ("tags" in data && validPageTags(tags))
    data.tags = normalizePageTags(tags, file);
  return { yaml, content, data: mergeData({}, data) };
};

/** @param {string} file @param {string} source @param {Record<string, string>} schemas */
export const liquidContent = async (file, source, schemas) => {
  const locations = new Map();
  const { yaml, content, data } = splitContent(file, source, locations);
  // Snippet bodies go directly to Markdown, but their blocks still pass
  // through render_block_liquid when included on another page.
  const renderPage = !file.startsWith("snippets/");
  const { fragments, computed, effective, authored } = fieldFragments(
    yaml,
    data,
    renderPage,
  );
  const checks = [
    checkPageReferences(effective, file, locations),
    checkBlocks(effective.blocks, locations, schemas, authored),
  ];
  // Only the blocks reach the caller. Snippet metadata is not in its scope.
  if (renderPage && hasLiquid(content)) {
    const start = source.length - content.length;
    fragments.push({ content, block: false, offset: (i) => start + i });
  }
  return {
    data: renderPage ? data : {},
    computed,
    pagination: renderPage ? paginationPaths(data) : undefined,
    fragments,
    checks,
  };
};
