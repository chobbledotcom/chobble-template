import fs from "node:fs";
import path from "node:path";
import { parseFrontMatter } from "@chobble/engine/front-matter";
import { renderMarkdown } from "@chobble/engine/markdown";
import { registerFilters } from "#eleventy/register.js";
import { toBlockArray } from "#utils/block-columns.js";
import { normaliseBlocks } from "#utils/block-schema.js";
import { memoize } from "#utils/fp/memoize.js";
import { processLiquidStrings } from "#utils/liquid-render.js";
import { snippetFilename } from "#utils/reference-paths.js";

/**
 * @typedef {{ context: { environments: Record<string, unknown> } }} LiquidFilterContext
 * @typedef {() => Promise<string>} AsyncHtmlProvider
 * @typedef {{ blocks?: Record<string, unknown>[] } & Record<string, unknown>} SnippetData
 */

/** @param {unknown[]} args */
const cacheKeyFromArgs = (args) => args.join(",");

/** @param {string} dirPath */
const ensureDir = (dirPath) => {
  if (!fs.existsSync(dirPath)) {
    fs.mkdirSync(dirPath, { recursive: true });
  }
  return dirPath;
};

/**
 * Snippet file path for a reference: a bare name, or the
 * `src/snippets/<name>.md` path Pages CMS saves. A page in another language
 * reads that language's own version, `src/snippets/<code>/<name>.md`, when
 * the site has written one, and the shared snippet otherwise.
 * @param {string} name
 * @param {string} baseDir
 * @param {string} [language] - The page language's code
 */
const snippetPath = (name, baseDir, language = "") => {
  const file = snippetFilename(name);
  const localised = path.join(baseDir, "src/snippets", language, file);
  return language && fs.existsSync(localised)
    ? localised
    : path.join(baseDir, "src/snippets", file);
};

/** @param {string} file - A snippet path from snippetPath */
const loadSnippet = (file) =>
  fs.existsSync(file) ? parseFrontMatter(fs.readFileSync(file, "utf8")) : null;

/**
 * @param {string} name
 * @param {string} baseDir
 * @param {string} language
 */
const loadNamedSnippet = (name, baseDir, language) =>
  loadSnippet(snippetPath(name, baseDir, language));

const readSnippetData = memoize(
  /**
   * A snippet's frontmatter, empty when the snippet does not exist. Its
   * `blocks` are validated and default-filled exactly like page blocks.
   * @param {string} name
   * @param {string} [baseDir]
   * @param {string} [language]
   * @returns {SnippetData}
   */
  (name, baseDir = process.cwd(), language = "") => {
    const data = loadNamedSnippet(name, baseDir, language)?.data;
    if (!data) return {};
    if (!Array.isArray(data.blocks)) return data;
    return {
      ...data,
      blocks: normaliseBlocks(data.blocks, ` in snippet "${name}"`),
    };
  },
  { cacheKey: cacheKeyFromArgs },
);

const renderSnippet = memoize(
  /**
   * @param {string} name
   * @param {string} [defaultString]
   * @param {string} [baseDir]
   * @param {string} [language]
   */
  (name, defaultString = "", baseDir = process.cwd(), language = "") => {
    const parsed = loadNamedSnippet(name, baseDir, language);
    return parsed ? renderMarkdown(parsed.content) : defaultString;
  },
  { cacheKey: cacheKeyFromArgs },
);

/**
 * @param {string} name
 * @param {string} [language] - The page language's code
 */
const snippetDataFilter = (name, language = "") =>
  readSnippetData(name, process.cwd(), language);

/**
 * The blocks a `snippet` block renders. The referenced snippet must exist:
 * a dangling reference fails the build instead of silently rendering
 * nothing. Liquid in the blocks resolves in blocks.html, like page blocks.
 * @param {string} name
 * @param {string} [language] - The page language's code
 */
const snippetBlocksFilter = (name, language = "") => {
  if (!fs.existsSync(snippetPath(name, process.cwd(), language))) {
    throw new Error(
      `Snippet block references "${name}", but src/snippets/ has no such snippet`,
    );
  }
  return toBlockArray(readSnippetData(name, process.cwd(), language).blocks);
};

/**
 * @this {LiquidFilterContext}
 * @param {Record<string, unknown>[] | undefined | null} blocks
 */
async function renderBlockLiquidFilter(blocks) {
  if (!blocks) return [];
  return processLiquidStrings(blocks, this.context.environments);
}

/** @param {import("#lib/types").UserConfig} eleventyConfig */
const configureFileUtils = (eleventyConfig) => {
  registerFilters(eleventyConfig)({
    snippet_data: snippetDataFilter,
    snippet_blocks: snippetBlocksFilter,
    markdown: /** @param {string | null | undefined} str */ (str) =>
      str ? renderMarkdown(str) : "",
    render_block_liquid: renderBlockLiquidFilter,
  });

  eleventyConfig.addShortcode(
    "render_snippet",
    /**
     * @param {string} name
     * @param {string} defaultString
     * @param {string} [language] - The page language's code
     */
    (name, defaultString, language) =>
      renderSnippet(name, defaultString, process.cwd(), language),
  );
};

export { configureFileUtils, ensureDir };
