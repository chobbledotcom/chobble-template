import { mergeData } from "#engine/data/merge.js";

import TemplateContent from "#engine/template-content.js";
import { findLayout, walkLayoutChain } from "#engine/template-file-slug.js";
import { getOrCreate, isExistingFile } from "#engine/util/helpers.js";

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
  const file = findLayout(path, isExistingFile);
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
  return getOrCreate(
    renderers.layouts,
    key,
    () => new TemplateContent(resolveLayout(key, renderers.config), renderers),
  );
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

  const layouts = walkLayoutChain(
    key,
    (current) => {
      const layout = layoutFor(current, renderers);
      return {
        id: layout.inputPath,
        nextKey: layout.frontMatter.layout,
        value: layout,
      };
    },
    (entry, origin) => {
      throw new Error(
        `Your layouts have a circular reference, starting at ${origin}! The layout at ${entry.id} was specified twice in this layout chain.`,
      );
    },
  );
  // Merge parent-first, render child-first.
  const data = mergeData(
    {},
    ...layouts.map((layout) => layout.frontMatter).reverse(),
  );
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
