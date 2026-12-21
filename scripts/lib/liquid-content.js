import { splitFrontMatter } from "@chobble/engine/front-matter";
import { isMap, isNode, isScalar, isSeq, parseDocument, visit } from "yaml";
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

/** @param {import("yaml").Scalar} node @returns {node is import("yaml").Scalar<string>} */
const isLiquidString = (node) =>
  typeof node.value === "string" && hasLiquid(node.value);

/** Visit values only. A scalar referenced by a YAML alias is authored at
 * its anchor, possibly outside the rendered subtree. Check it there once.
 * @param {Document} doc @param {string} yaml @param {boolean} block
 * @param {unknown[]} roots @param {Fragment[]} [fragments] */
const collectStrings = (doc, yaml, block, roots, fragments = []) => {
  const seen = new Set();
  /** @param {unknown} root */
  const walk = (root) => {
    if (!isNode(root) || seen.has(root)) return;
    seen.add(root);
    visit(root, {
      Alias: (_, alias) => walk(alias.resolve(doc)),
      Scalar: (key, node) => {
        if (key === "key" || !isLiquidString(node)) return;
        const offset = scalarOffset(node, yaml);
        fragments.push({ content: node.value, block, offset });
      },
    });
  };
  for (const root of roots) walk(root);
  return fragments;
};

/** @param {Document} doc @param {string} yaml @param {boolean} renderPage */
const fieldFragments = (doc, yaml, renderPage) => {
  const blocks = isSeq(doc.contents) ? doc.contents : doc.get("blocks", true);
  const fields = renderPage
    ? collectStrings(doc, yaml, false, [
        doc.get("permalink", true),
        doc.get("eleventyComputed", true),
      ])
    : [];
  return blocks ? collectStrings(doc, yaml, true, [blocks], fields) : fields;
};

/** @param {Document} doc */
const paginationPaths = (doc) => {
  const node = doc.getIn(["pagination", "data"], true);
  if (!isScalar(node) || typeof node.value !== "string" || !node.range) return;
  const [start, end] = node.range;
  const alias = doc.getIn(["pagination", "alias"]);
  return {
    source: pathParts(node.value),
    alias: typeof alias === "string" && alias ? pathParts(alias) : [],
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
  const fields = fieldFragments(doc, yaml, renderPage);
  return {
    data,
    pagination: paginationPaths(doc),
    fragments: renderPage
      ? fields.concat(bodyFragment(source, content))
      : fields,
  };
};
