import { splitFrontMatter } from "@chobble/engine/front-matter";
import { isAlias, isMap, isScalar, isSeq, parseDocument } from "yaml";
import { pathParts } from "#engine/Data/DataPath.js";
import { scalarOffset } from "#scripts/lib/liquid-scalar.js";

/**
 * @typedef {import("#scripts/lib/liquid-parts.js").Fragment} Fragment
 * @typedef {import("yaml").Document} Document
 * @typedef {Record<string, unknown>} Fields
 */

/** @param {string} content */
const hasLiquid = (content) => content.includes("{{") || content.includes("{%");

/** @param {unknown} override */
const usesLiquid = (override) =>
  override === undefined ||
  (typeof override === "string" &&
    override
      .toLowerCase()
      .split(",")
      .some((name) => name.trim() === "liquid"));

/** @param {string} source @param {string} content @returns {Fragment[]} */
const bodyFragment = (source, content) => {
  const start = source.length - content.length;
  return hasLiquid(content)
    ? [{ content, block: false, offset: (i) => start + i }]
    : [];
};

/** @param {unknown} node @returns {node is import("yaml").Scalar<string>} */
const isLiquidString = (node) =>
  isScalar(node) && typeof node.value === "string" && hasLiquid(node.value);

/** @param {Document} doc @param {unknown} node */
const resolveNode = (doc, node) => (isAlias(node) ? node.resolve(doc) : node);

/** @param {Document} doc @param {unknown} source */
const mergeSources = (doc, source) => {
  const node = resolveNode(doc, source);
  return isSeq(node) ? node.items : [node];
};

/** @param {Document} doc @param {unknown} key */
const fieldKey = (doc, key) => {
  const node = resolveNode(doc, key);
  const value = isScalar(node) ? node.value : node;
  return typeof value === "symbol" ? value : String(value);
};

/** Unlike doc.toJS(), AST getters ignore YAML merges. Retain the winning
 * nodes (and their ranges): own keys win, then merge sources left to right.
 * The YAML parser represents an unquoted merge key as a symbol.
 * @param {Document} doc @param {unknown} source @param {Map<string, unknown>} [fields]
 * @returns {Map<string, unknown>} */
const effectiveFields = (doc, source, fields = new Map()) => {
  const node = resolveNode(doc, source);
  if (!isMap(node)) return fields;
  const merges = [];
  for (const { key, value } of node.items) {
    const name = fieldKey(doc, key);
    if (typeof name === "symbol") merges.push(...mergeSources(doc, value));
    else if (!fields.has(name)) fields.set(name, resolveNode(doc, value));
  }
  for (const item of merges) effectiveFields(doc, item, fields);
  return fields;
};

/** @param {Document} doc @param {unknown} node */
const childValues = (doc, node) => {
  if (isSeq(node)) return node.items;
  return isMap(node) ? effectiveFields(doc, node).values() : [];
};

/** Walk only rendered values, never their keys or shadowed defaults.
 * @param {Document} doc @param {string} yaml @param {boolean} block
 * @param {unknown[]} roots @param {Fragment[]} [fragments] */
const collectStrings = (doc, yaml, block, roots, fragments = []) => {
  const seen = new Set();
  /** @param {unknown} root */
  const walk = (root) => {
    const node = resolveNode(doc, root);
    if (seen.has(node)) return;
    seen.add(node);
    if (isLiquidString(node)) {
      const offset = scalarOffset(node, yaml);
      fragments.push({ content: node.value, block, offset });
      return;
    }
    for (const child of childValues(doc, node)) walk(child);
  };
  for (const root of roots) walk(root);
  return fragments;
};

/** @param {Document} doc @param {string} yaml @param {Map<string, unknown>} nodes @param {boolean} renderPage */
const fieldFragments = (doc, yaml, nodes, renderPage) => {
  const blocks = isSeq(doc.contents) ? doc.contents : nodes.get("blocks");
  const fields = renderPage
    ? collectStrings(doc, yaml, false, [
        nodes.get("permalink"),
        nodes.get("eleventyComputed"),
      ])
    : [];
  return blocks ? collectStrings(doc, yaml, true, [blocks], fields) : fields;
};

/** @param {Document} doc @param {unknown} pagination */
const paginationPaths = (doc, pagination) => {
  const fields = effectiveFields(doc, pagination);
  const node = fields.get("data");
  if (!isScalar(node) || typeof node.value !== "string" || !node.range) return;
  const [start, end] = node.range;
  const alias = fields.get("alias");
  return {
    source: pathParts(node.value),
    alias:
      isScalar(alias) && typeof alias.value === "string" && alias.value
        ? pathParts(alias.value)
        : [],
    start,
    length: end - start,
  };
};

/** Use the engine's fence boundaries. Pad the opening fence so YAML token
 * ranges, including CRLFs and a possible BOM, are already file-relative.
 * @param {string} file @param {string} source */
const splitContent = (file, source) => {
  if (/\.ya?ml$/.test(file)) return { yaml: source, content: "" };
  const { header, content, language } = splitFrontMatter(source);
  if (language && !["yaml", "yml", "json"].includes(language)) {
    throw new Error(`Unsupported front matter language: ${language}`);
  }
  const yaml = header ? " ".repeat(source.indexOf("\n")) + header : "";
  return { yaml, content };
};

/** @param {Document} doc @returns {Fields} */
const pageFields = (doc) => (isMap(doc.contents) ? doc.toJS() : {});

/** @param {string} file @param {string} source */
export const liquidContent = async (file, source) => {
  const { yaml, content } = splitContent(file, source);
  const doc = parseDocument(yaml, { keepSourceTokens: true, merge: true });
  if (doc.errors.length) throw doc.errors[0];
  const data = pageFields(doc);
  // Snippet bodies go directly to Markdown, but their blocks still pass
  // through render_block_liquid when included on another page.
  const renderPage =
    !file.startsWith("snippets/") && usesLiquid(data.templateEngineOverride);
  const nodes = effectiveFields(doc, doc.contents);
  const fields = fieldFragments(doc, yaml, nodes, renderPage);
  return {
    data,
    pagination: paginationPaths(doc, nodes.get("pagination")),
    fragments: renderPage
      ? fields.concat(bodyFragment(source, content))
      : fields,
  };
};
