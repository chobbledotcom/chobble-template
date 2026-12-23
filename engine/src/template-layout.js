import { statSync } from "node:fs";
import { mergeData } from "#engine/data/merge.js";

import TemplateContent from "#engine/template-content.js";
import { findLayout } from "#engine/template-file-slug.js";

/**
 * @typedef {import("#engine/template-config.js").RuntimeConfig} RuntimeConfig
 * @typedef {{ layouts: Map<string, TemplateContent>, config: RuntimeConfig }} LayoutRenderers
 * @typedef {{ layouts: TemplateContent[], data: Record<string, unknown> }} LayoutChain
 */

/**
 * @param {string} key
 * @param {RuntimeConfig} config
 */
function resolveLayout(key, config) {
  const path = config.directories.getLayoutPath(key);
  const file = findLayout(path, (name) =>
    Boolean(statSync(name, { throwIfNoEntry: false })?.isFile()),
  );
  if (file) return file;
  throw new Error(`Layout "${key}" does not exist at ${path}.`);
}

// Keep a Markdown layout from parsing an already rendered Markdown page again.
// https://github.com/11ty/eleventy/issues/3954
const rawStart = "<![CDATA[STARTRAW";
const rawEnd = "ENDRAW]]>";

/**
 * @param {string} key
 * @param {LayoutRenderers} renderers
 * @returns {TemplateContent}
 */
function layoutFor(key, renderers) {
  const { layouts } = renderers;
  const existing = layouts.get(key);
  if (existing) return existing;
  const created = new TemplateContent(
    resolveLayout(key, renderers.config),
    renderers,
  );
  layouts.set(key, created);
  return created;
}

// Detect cycles by resolved path: "base" and "base.html" can name the same file.
/**
 * @param {string} key
 * @param {LayoutRenderers} renderers
 * @returns {LayoutChain}
 */
export function layoutChain(key, renderers) {
  const first = layoutFor(key, renderers);
  if (first.chain) return first.chain;

  const seen = new Set();
  /** @type {TemplateContent[]} */
  const layouts = [];
  /** @type {Record<string, unknown>[]} */
  const headers = [];
  /** @type {TemplateContent | undefined} */
  let layout = first;
  while (layout) {
    if (seen.has(layout.inputPath)) {
      throw new Error(
        `Your layouts have a circular reference, starting at ${key}! The layout at ${layout.inputPath} was specified twice in this layout chain.`,
      );
    }
    seen.add(layout.inputPath);
    layouts.push(layout);
    /** @type {Record<string, unknown>} */
    const header = layout.frontMatter;
    headers.push(header);
    layout =
      typeof header.layout === "string" && header.layout
        ? layoutFor(header.layout, renderers)
        : undefined;
  }
  // Merge parent-first, render child-first.
  const data = mergeData({}, ...headers.reverse());
  delete data.layout;
  first.chain = { layouts, data };
  return first.chain;
}

/**
 * @param {TemplateContent[]} layouts
 * @param {{ templateContent: string, template: { extension: string }, data: Record<string, unknown> }} page
 */
export async function renderLayout(layouts, page) {
  let content = page.templateContent;
  for (const layout of layouts) {
    const wrap = layout.extension === "md" && page.template.extension === "md";
    if (wrap) content = rawStart + content + rawEnd;
    content = await layout.renderBody({ ...page.data, content });
    if (wrap) content = content.replaceAll(rawStart, "").replaceAll(rawEnd, "");
  }
  return content;
}
