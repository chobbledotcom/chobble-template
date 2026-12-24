import { statSync } from "node:fs";
import { debuglog, styleText } from "node:util";
import { resolveComputed } from "#engine/data/computed-data.js";
import { dataPath, getData } from "#engine/data/data-path.js";
import { isPlainObject, mergeData } from "#engine/data/merge.js";
import {
  TemplateContentPrematureUseError,
  withBuildError,
} from "#engine/errors.js";
import { paginate, paginationOf } from "#engine/pagination.js";
import TemplateContent from "#engine/template-content.js";
import { layoutKey, templateFileInfo } from "#engine/template-file-slug.js";
import { layoutChain, renderLayout } from "#engine/template-layout.js";
import {
  defaultPermalink,
  outputLocations,
  writeOutputFile,
} from "#engine/template-permalink.js";
import { parseIsoDate } from "#engine/util/date-parse.js";
import { mapLiquidValue } from "#engine/util/liquid-value.js";
import {
  checkReservedData,
  checkReservedPath,
} from "#engine/util/reserved-data.js";

/**
 * Template model combining front matter, data cascade, computed fields,
 * pagination, layouts, and output writing.
 * Nested strings resolve into fresh values because pagination variants share
 * computed definitions (including arrays and their object elements).
 * Function-valued permalinks run once for both url and outputPath; only a
 * completed lookup is cached so pending-field reads retry cleanly.
 * Site HTML transforms need local paths for images, so prefixHtml runs last.
 * Collection-only pages already have their rendered body.
 * Filesystems without birth time report the Unix epoch.
 *
 * @typedef {import("#engine/template-content.js").Renderers} Renderers
 * @typedef {import("#engine/data/template-data.js").default} TemplateData
 * @typedef {{ inputPath: string, finish: () => Promise<unknown> }} DeferredTask
 * @typedef {{ url: string | false, outputPath: string | false, inputPath: string, fileSlug: string, filePathStem: string, date: Date }} PageObject
 * @typedef {{ url: string | false, outputPath: string | false }} Locations
 * @typedef {{
 *   template: Template,
 *   pageNumber: number | undefined,
 *   data: Record<string, unknown>,
 *   page: PageObject,
 *   inputPath: string,
 *   fileSlug: string,
 *   filePathStem: string,
 *   date: Date,
 *   readonly outputPath: string | false,
 *   readonly url: string | false,
 *   templateContent: string,
 *   readonly content: string,
 *   _templateContent?: string,
 * }} TemplatePage
 */

const debug = debuglog("chobble:template");

/** @type {() => Map<string[], unknown>} */
const emptyComputedMap = () => new Map();
/** @type {() => Set<TemplatePage>} */
const emptyPages = () => new Set();
/** @type {() => Locations | undefined} */
const noLocations = () => undefined;
/** @param {unknown} value @returns {object} */
const asObject = (value) => /** @type {object} */ (value);
/** @param {unknown} value @returns {PageObject} */
const asPageObject = (value) => /** @type {PageObject} */ (value);

class Template extends TemplateContent {
  /**
   * @param {string} inputPath
   * @param {Renderers} renderers
   */
  constructor(inputPath, renderers) {
    super(inputPath, renderers);
    this.file = templateFileInfo(inputPath, this.config.directories.input);
  }

  /** @param {string} key */
  getLayout(key) {
    return withBuildError(
      `Problem creating an Eleventy Layout for the "${this.inputPath}" template file.`,
      () => layoutChain(key, this.renderers),
    );
  }

  /** @param {Record<string, unknown>} data */
  async #outputLocations(data) {
    let permalink = data.permalink;
    if (permalink == null || permalink === "") {
      permalink = defaultPermalink(
        this.file.dir,
        this.file.name,
        paginationOf(data)?.pageNumber,
      );
    } else if (typeof permalink === "function") {
      permalink = await permalink(data);
    } else if (typeof permalink === "string") {
      permalink = await this.renderExpression(permalink, data);
    }
    return outputLocations(permalink, this.config.directories.output);
  }

  /** @param {Date} date */
  #pageIdentity(date) {
    return {
      inputPath: this.inputPath,
      fileSlug: this.file.fileSlug,
      filePathStem: this.file.filePathStem,
      date,
    };
  }

  /**
   * @param {TemplateData} templateData
   * @returns {Promise<Record<string, unknown>>}
   */
  async getData(templateData) {
    const localData = await templateData.getTemplateDirectoryData(
      this.inputPath,
    );
    const globalData = await templateData.getGlobalData();
    const layout = layoutKey(this.frontMatter, localData, globalData);
    const layoutData =
      typeof layout === "string" && layout
        ? this.getLayout(layout).data
        : undefined;
    const mergedData = mergeData(
      {},
      globalData,
      layoutData === undefined ? {} : layoutData,
      localData,
      this.frontMatter,
    );
    checkReservedData(mergedData, this.inputPath);
    return mergeData(mergedData, {
      page: this.#pageIdentity(this.getMappedDate(mergedData.date)),
    });
  }

  /**
   * @param {unknown} value
   * @param {Record<string, unknown>} data
   */
  #renderValue(value, data) {
    return mapLiquidValue(value, (text) => this.renderExpression(text, data));
  }

  /**
   * @param {Map<string[], unknown>} computed
   * @param {Map<string, string[]>} seen
   * @param {string[]} parts
   * @param {unknown} value
   */
  #storeComputed(computed, seen, parts, value) {
    checkReservedPath(parts, this.inputPath);
    const id = JSON.stringify(parts);
    const previous = seen.get(id);
    if (previous) computed.delete(previous);
    seen.set(id, parts);
    const entry =
      typeof value === "string" || Array.isArray(value)
        ? /** @param {Record<string, unknown>} input */ (input) =>
            this.#renderValue(value, input)
        : value;
    computed.set(parts, entry);
  }

  /**
   * @param {Record<string, unknown>} data
   * @param {Map<string[], unknown>} computed
   * @param {Map<string, string[]>} seen
   * @param {string} name
   * @param {unknown} value
   * @param {string[]} prefix
   */
  #registerField(data, computed, seen, name, value, prefix) {
    const branch = prefix.length ? getData(data, prefix) : data;
    const parts = [...prefix, ...dataPath(branch, name)];
    if (!isPlainObject(value)) {
      this.#storeComputed(computed, seen, parts, value);
      return;
    }
    if (parts[0] !== "page" || parts.length > 1) {
      checkReservedPath(parts, this.inputPath);
    }
    this.#addFields(data, computed, seen, value, parts);
  }

  /**
   * @param {Record<string, unknown>} data
   * @param {Map<string[], unknown>} computed
   * @param {Map<string, string[]>} seen
   * @param {Record<string, unknown>} fields
   * @param {string[]} [prefix]
   */
  #addFields(data, computed, seen, fields, prefix = []) {
    for (const [name, value] of Object.entries(fields)) {
      this.#registerField(data, computed, seen, name, value, prefix);
    }
  }

  /**
   * @param {Record<string, unknown>} data
   * @param {DeferredTask[]} deferred
   */
  async #compute(data, deferred) {
    if (!isPlainObject(data.eleventyComputed)) {
      Object.assign(asObject(data.page), await this.#outputLocations(data));
      return;
    }

    const computed = emptyComputedMap();
    let locations = noLocations();
    /** @param {Record<string, unknown>} input */
    const resolveLocations = async (input) => {
      if (locations === undefined) {
        locations = await this.#outputLocations(input);
      }
      return locations;
    };
    computed.set(
      ["page", "url"],
      /** @param {Record<string, unknown>} input */ async (input) =>
        (await resolveLocations(input)).url,
    );
    computed.set(
      ["page", "outputPath"],
      /** @param {Record<string, unknown>} input */ async (input) =>
        (await resolveLocations(input)).outputPath,
    );
    this.#addFields(data, computed, new Map(), data.eleventyComputed);
    const finish = await resolveComputed(data, computed);
    if (finish) {
      deferred.splice(deferred.length, 0, {
        inputPath: this.inputPath,
        finish,
      });
    }
  }

  /**
   * @param {Record<string, unknown>} variant
   * @returns {TemplatePage}
   */
  #createPageObject(variant) {
    const page = asPageObject(variant.page);
    return {
      template: this,
      pageNumber: paginationOf(variant)?.pageNumber,
      data: variant,
      page,
      ...this.#pageIdentity(page.date),
      get outputPath() {
        return page.outputPath;
      },
      get url() {
        return page.url;
      },
      get templateContent() {
        if (Object.hasOwn(this, "_templateContent")) {
          return this._templateContent === undefined
            ? ""
            : this._templateContent;
        }
        const path =
          this.inputPath +
          (this.pageNumber ? ` (page ${this.pageNumber})` : "");
        throw new TemplateContentPrematureUseError(
          `Tried to use templateContent too early on ${path}`,
          this,
        );
      },
      set templateContent(content) {
        this._templateContent = content;
      },
      get content() {
        return this.templateContent;
      },
    };
  }

  /**
   * @param {Record<string, unknown>} data
   * @param {DeferredTask[]} deferred
   * @returns {Promise<TemplatePage[]>}
   */
  async getTemplates(data, deferred) {
    const variants =
      "pagination" in data ? paginate(data, this.inputPath) : [data];
    const pages = emptyPages();
    for (const variant of variants) {
      await this.#compute(variant, deferred);
      pages.add(this.#createPageObject(variant));
    }
    return Array.from(pages);
  }

  /**
   * @param {string} outputPath
   * @param {string} finalContent
   */
  #write(outputPath, finalContent) {
    writeOutputFile(
      outputPath,
      this.config.directories.output,
      this.inputPath,
      finalContent,
    );
    const { logger } = this.config;
    if (logger.logsFiles) {
      const suffix = this.extension === "liquid" ? "" : " (liquid)";
      logger.logWithOptions({
        message: `Writing ${outputPath} ${styleText("gray", `from ${this.inputPath}${suffix}`)}`,
      });
    }
    debug("%s written.", outputPath);
  }

  /** @param {TemplatePage} page */
  #initialContent(page) {
    const { layout } = page.data;
    return typeof layout === "string" && layout
      ? renderLayout(this.getLayout(layout).layouts, {
          ...page,
          template: this,
        })
      : page.templateContent;
  }

  /** @param {TemplatePage} page */
  async #renderPage(page) {
    let content = await this.#initialContent(page);
    if (
      !content ||
      page.outputPath === false ||
      !page.outputPath.endsWith(".html")
    ) {
      return content;
    }

    // The site needs local paths to process images. Prefix its generated links last.
    const { transformHtml, prefixHtml } = this.config;
    if (transformHtml) {
      content = await transformHtml(content);
      if (typeof content !== "string") {
        throw new TypeError(
          `Expected transformHtml to return a string for ${page.outputPath}.`,
        );
      }
    }
    return prefixHtml ? prefixHtml(content) : content;
  }

  /** @param {TemplatePage[]} pages */
  async writePages(pages) {
    let written = 0;
    for (const page of pages) {
      // Collection-only pages already have their rendered body.
      if (page.outputPath === false) continue;
      this.#write(page.outputPath, await this.#renderPage(page));
      written++;
    }
    return written;
  }

  /** @param {"birthtimeMs" | "ctimeMs"} key */
  #fileDate(key) {
    const stat = statSync(this.inputPath);
    // Filesystems without birth time report the Unix epoch.
    return stat[key] ? new Date(stat[key]) : new Date();
  }

  /** @param {string} value */
  #getStringDate(value) {
    const mode = value.toLowerCase();
    if (mode === "created") return this.#fileDate("birthtimeMs");
    if (mode === "last modified") return this.#fileDate("ctimeMs");
    return parseIsoDate(value, this.inputPath);
  }

  /** @param {unknown} value */
  getMappedDate(value) {
    if (!value) {
      const date = this.inputPath.match(/\d{4}-\d{2}-\d{2}/)?.[0];
      return date
        ? parseIsoDate(date, this.inputPath)
        : this.#fileDate("birthtimeMs");
    }
    if (value instanceof Date && !Number.isNaN(value.getTime())) return value;
    if (typeof value !== "string") {
      throw new Error(
        `Expected a Date or ISO date string for \`date\` in ${this.inputPath}, got ${value}`,
      );
    }
    return this.#getStringDate(value);
  }
}

export default Template;
