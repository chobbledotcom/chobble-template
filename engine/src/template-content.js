import { readFileSync } from "node:fs";
import { extname } from "node:path";
import { debuglog } from "node:util";
import TemplateData from "#engine/data/template-data.js";
import { createLiquid } from "#engine/engines/liquid.js";
import { renderMarkdown } from "#engine/engines/markdown.js";
import { BuildError } from "#engine/errors.js";
import { parseFrontMatter } from "#engine/front-matter.js";

const debug = debuglog("chobble:content");

/** @param {string} text */
const hasLiquid = (text) => text.includes("{%") || text.includes("{{");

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
    try {
      this.#source = parseFrontMatter(source);
      return TemplateData.cleanupData(this.#source.data, this.inputPath);
    } catch (error) {
      throw new BuildError(
        `Having trouble reading front matter from template ${this.inputPath}`,
        error,
      );
    }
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
    let parsed = compiled.get(source);
    if (!this.renderers.liquid) {
      this.renderers.liquid = createLiquid(this.config);
    }
    const liquid = this.renderers.liquid;
    if (!parsed) {
      try {
        parsed = liquid.parse(source, this.inputPath);
        compiled.set(source, parsed);
      } catch (error) {
        throw new BuildError(
          `Having trouble compiling template ${this.inputPath}`,
          error,
        );
      }
    }
    try {
      return await liquid.render(parsed, data, {
        globals: {
          page: data.page,
          // Setting up a context isn't itself a collection dependency.
          get collections() {
            return data.collections;
          },
        },
      });
    } catch (error) {
      debug("Having trouble rendering %s: %O", this.inputPath, source);
      throw new BuildError(
        `Having trouble rendering template ${this.inputPath}`,
        error,
      );
    }
  }

  /**
   * @param {string} source
   * @param {Record<string, unknown>} data
   * @returns {string | Promise<string>}
   */
  renderExpression(source, data) {
    return hasLiquid(source) ? this.#renderLiquid(source, data) : source;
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
    const { content } = this.#source;
    const markdown = this.extension === "md";
    if (!hasLiquid(content)) {
      this.#staticBody =
        markdown && content ? renderMarkdown(content) : content;
      return this.#staticBody;
    }
    const result = this.#renderLiquid(content, data);
    return markdown ? result.then(renderMarkdown) : result;
  }
}

export default TemplateContent;
