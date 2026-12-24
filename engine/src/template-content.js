import { readFileSync } from "node:fs";
import { extname } from "node:path";
import { debuglog } from "node:util";
import TemplateData from "#engine/data/template-data.js";
import { createLiquid } from "#engine/engines/liquid.js";
import { renderMarkdown } from "#engine/engines/markdown.js";
import { withBuildError, withBuildErrorAsync } from "#engine/errors.js";
import { parseFrontMatter } from "#engine/front-matter.js";
import { getOrCreate } from "#engine/util/helpers.js";
import { hasLiquid } from "#engine/util/liquid-value.js";

const debug = debuglog("chobble:content");

/**
 * @typedef {{
 *   config: import("#engine/template-config.js").RuntimeConfig,
 *   layouts: Map<string, TemplateContent>,
 *   liquid?: import("liquidjs").Liquid,
 * }} Renderers
 */

class TemplateContent {
  /** @type {{ content: string, data: Record<string, unknown> } | undefined} */
  #source;
  /** @type {string | undefined} */
  #staticBody;
  /** @type {Map<string, import("liquidjs").Template[]> | undefined} */
  #compiled;
  /** @type {import("#engine/template-layout.js").LayoutChain | undefined} */
  chain;

  /**
   * @param {string} inputPath
   * @param {Renderers} renderers
   */
  constructor(inputPath, renderers) {
    this.inputPath = inputPath;
    this.renderers = renderers;
    this.config = renderers.config;
    this.extension = extname(inputPath).slice(1).toLowerCase();
  }

  get frontMatter() {
    if (this.#source) return this.#source.data;
    const { templateCache } = this.config;
    let source = templateCache.get(this.inputPath);
    if (source === undefined) {
      source = readFileSync(this.inputPath, "utf8");
      templateCache.set(this.inputPath, source);
    }
    return withBuildError(
      `Having trouble reading front matter from template ${this.inputPath}`,
      () => {
        this.#source = parseFrontMatter(source);
        return TemplateData.cleanupData(this.#source.data, this.inputPath);
      },
    );
  }

  // Cache only Liquid parsing, not its result. A body and a computed field
  // can share the same source, but only the body gets Markdown formatting.
  /**
   * @param {string} source
   * @param {Record<string, unknown>} data
   * @returns {Promise<string>}
   */
  async #renderLiquid(source, data) {
    if (!this.#compiled) this.#compiled = new Map();
    const compiled = this.#compiled;
    const liquid = this.renderers.liquid
      ? this.renderers.liquid
      : createLiquid(this.config);
    this.renderers.liquid = liquid;
    const parsed = getOrCreate(compiled, source, () =>
      withBuildError(
        `Having trouble compiling template ${this.inputPath}`,
        () => liquid.parse(source, this.inputPath),
      ),
    );
    return withBuildErrorAsync(
      () => {
        debug("Having trouble rendering %s: %O", this.inputPath, source);
        return `Having trouble rendering template ${this.inputPath}`;
      },
      () =>
        liquid.render(parsed, data, {
          globals: {
            page: data.page,
            // Setting up a context isn't itself a collection dependency.
            get collections() {
              return data.collections;
            },
          },
        }),
    );
  }

  /**
   * @param {string} source
   * @param {Record<string, unknown>} data
   * @returns {string | Promise<string>}
   */
  renderExpression(source, data) {
    return hasLiquid(source) ? this.#renderLiquid(source, data) : source;
  }

  /** @param {Promise<string>} result */
  async #renderMarkdownBody(result) {
    return renderMarkdown(await result);
  }

  /**
   * @param {Record<string, unknown>} data
   * @returns {string | Promise<string>}
   */
  renderBody(data) {
    if (this.#staticBody !== undefined) return this.#staticBody;
    if (!this.#source) {
      throw new Error(`Front matter not loaded for ${this.inputPath}`);
    }
    const markdown = this.extension === "md";
    if (!hasLiquid(this.#source.content)) {
      this.#staticBody =
        markdown && this.#source.content
          ? renderMarkdown(this.#source.content)
          : this.#source.content;
      return this.#staticBody;
    }
    const result = this.#renderLiquid(this.#source.content, data);
    return markdown ? this.#renderMarkdownBody(result) : result;
  }
}

export default TemplateContent;
