import { readFileSync } from "node:fs";
import { extname } from "node:path";
import { debuglog } from "node:util";
import TemplateData from "./Data/TemplateData.js";
import { createLiquid } from "./Engines/Liquid.js";
import { renderMarkdown } from "./Engines/Markdown.js";
import { BuildError } from "./Errors.js";
import { parseFrontMatter } from "./FrontMatter.js";

const debug = debuglog("chobble:content");

const hasLiquid = (text) => text.includes("{%") || text.includes("{{");

class TemplateContent {
  #source;
  #staticBody;
  #compiled;

  constructor(inputPath, renderers) {
    this.inputPath = inputPath;
    this.renderers = renderers;
    this.config = renderers.config;
    this.extension = extname(inputPath).slice(1).toLowerCase();
  }

  get frontMatter() {
    if (this.#source) return this.#source.data;
    const { templateCache } = this.config;
    if (!templateCache.has(this.inputPath)) {
      templateCache.set(this.inputPath, readFileSync(this.inputPath, "utf8"));
    }
    const source = templateCache.get(this.inputPath);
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
  async #renderLiquid(source, data) {
    if (!this.#compiled) this.#compiled = new Map();
    const compiled = this.#compiled;
    let parsed = compiled.get(source);
    if (!parsed) {
      try {
        if (!this.renderers.liquid) {
          this.renderers.liquid = createLiquid(this.config);
        }
        parsed = this.renderers.liquid.parse(source, this.inputPath);
        compiled.set(source, parsed);
      } catch (error) {
        throw new BuildError(
          `Having trouble compiling template ${this.inputPath}`,
          error,
        );
      }
    }
    try {
      return await this.renderers.liquid.render(parsed, data, {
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

  renderExpression(source, data) {
    return hasLiquid(source) ? this.#renderLiquid(source, data) : source;
  }

  renderBody(data) {
    if (this.#staticBody !== undefined) return this.#staticBody;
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
