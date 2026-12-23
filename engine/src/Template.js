import { statSync } from "node:fs";
import { debuglog, styleText } from "node:util";
import { resolveComputed } from "./Data/ComputedData.js";
import { dataPath, getData } from "./Data/DataPath.js";
import { isPlainObject, mergeData } from "./Data/Merge.js";
import { BuildError, TemplateContentPrematureUseError } from "./Errors.js";
import { paginate } from "./Pagination.js";
import TemplateContent from "./TemplateContent.js";
import { layoutKey, templateFileInfo } from "./TemplateFileSlug.js";
import { layoutChain, renderLayout } from "./TemplateLayout.js";
import {
  defaultPermalink,
  outputLocations,
  writeOutputFile,
} from "./TemplatePermalink.js";
import { fromISOtoDateUTC } from "./Util/DateParse.js";
import { mapLiquidValue } from "./Util/LiquidValue.js";
import { checkReservedData, checkReservedPath } from "./Util/ReservedData.js";

const debug = debuglog("chobble:template");

class Template extends TemplateContent {
  constructor(inputPath, renderers) {
    super(inputPath, renderers);
    this.file = templateFileInfo(inputPath, this.config.directories.input);
  }

  getLayout(layoutKey) {
    try {
      return layoutChain(layoutKey, this.renderers);
    } catch (e) {
      throw new BuildError(
        `Problem creating an Eleventy Layout for the "${this.inputPath}" template file.`,
        e,
      );
    }
  }

  async #outputLocations(data) {
    let permalink = data.permalink;
    if (permalink == null || permalink === "") {
      permalink = defaultPermalink(
        this.file.dir,
        this.file.name,
        data.pagination?.pageNumber,
      );
    } else if (typeof permalink === "function") {
      permalink = await permalink(data);
    } else if (typeof permalink === "string") {
      permalink = await this.renderExpression(permalink, data);
    }
    return outputLocations(permalink, this.config.directories.output);
  }

  #pageIdentity(date) {
    return {
      inputPath: this.inputPath,
      fileSlug: this.file.fileSlug,
      filePathStem: this.file.filePathStem,
      date,
    };
  }

  async getData(templateData) {
    const localData = await templateData.getTemplateDirectoryData(
      this.inputPath,
    );
    const globalData = await templateData.getGlobalData();
    const frontMatterData = this.frontMatter;
    const layout = layoutKey(frontMatterData, localData, globalData);
    const layoutData = layout && this.getLayout(layout).data;
    const mergedData = mergeData(
      {},
      globalData,
      layoutData,
      localData,
      frontMatterData,
    );
    checkReservedData(mergedData, this.inputPath);
    return mergeData(mergedData, {
      page: this.#pageIdentity(this.getMappedDate(mergedData.date)),
    });
  }

  // Resolve nested strings into fresh values: pagination variants share the
  // original computed definitions, including arrays and their object elements.
  #renderValue(value, data) {
    return mapLiquidValue(value, (text) => this.renderExpression(text, data));
  }

  #storeComputed(computed, seen, parts, value) {
    checkReservedPath(parts, this.inputPath);
    const id = JSON.stringify(parts);
    if (seen.has(id)) computed.delete(seen.get(id));
    seen.set(id, parts);
    const entry =
      typeof value === "string" || Array.isArray(value)
        ? (input) => this.#renderValue(value, input)
        : value;
    computed.set(parts, entry);
  }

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

  #addFields(data, computed, seen, fields, prefix = []) {
    for (const [name, value] of Object.entries(fields)) {
      this.#registerField(data, computed, seen, name, value, prefix);
    }
  }

  async #compute(data, deferred) {
    const fields = data.eleventyComputed;
    if (!isPlainObject(fields)) {
      Object.assign(data.page, await this.#outputLocations(data));
      return;
    }

    const computed = new Map();
    // A function-valued permalink must run only once for both fields.
    let locations;
    // Cache only a completed lookup: a read of a pending field interrupts it.
    const resolve = async (input) =>
      (locations ??= await this.#outputLocations(input));
    computed.set(["page", "url"], async (input) => (await resolve(input)).url);
    computed.set(
      ["page", "outputPath"],
      async (input) => (await resolve(input)).outputPath,
    );
    this.#addFields(data, computed, new Map(), fields);
    const finish = await resolveComputed(data, computed);
    if (finish) deferred.push({ inputPath: this.inputPath, finish });
  }

  async getTemplates(data, deferred) {
    const variants =
      "pagination" in data ? paginate(data, this.inputPath) : [data];
    const pages = [];
    for (const variant of variants) {
      await this.#compute(variant, deferred);
      const { page } = variant;
      pages.push({
        template: this,
        pageNumber: variant.pagination?.pageNumber,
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
          if (Object.hasOwn(this, "_templateContent"))
            return this._templateContent;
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
      });
    }
    return pages;
  }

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

  async #renderPage(page) {
    const { layout } = page.data;
    let content = layout
      ? await renderLayout(this.getLayout(layout).layouts, page)
      : page.templateContent;
    if (!content || !page.outputPath.endsWith(".html")) return content;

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

  #fileDate(key) {
    const stat = statSync(this.inputPath);
    // Filesystems without birth time report the Unix epoch.
    return stat[key] ? new Date(stat[key]) : new Date();
  }

  #getStringDate(value) {
    const mode = value.toLowerCase();
    if (mode === "created") return this.#fileDate("birthtimeMs");
    if (mode === "last modified") return this.#fileDate("ctimeMs");
    return fromISOtoDateUTC(value, this.inputPath);
  }

  getMappedDate(value) {
    if (!value) {
      const date = this.inputPath.match(/\d{4}-\d{2}-\d{2}/)?.[0];
      return date
        ? fromISOtoDateUTC(date, this.inputPath)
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
