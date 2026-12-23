import { existsSync, readFileSync } from "node:fs";
import { posix as path } from "node:path";
import { normalizeDataTags } from "#engine/data/collection-names.js";
import { getData, setData } from "#engine/data/data-path.js";
import { isPlainObject, mergeData } from "#engine/data/merge.js";
import { BuildError } from "#engine/errors.js";
import { CONFIG_FILE } from "#engine/template-config.js";
import { fileKey } from "#engine/util/path-normalizer.js";
import { importProjectModule } from "#engine/util/project-modules.js";
import { checkReservedData } from "#engine/util/reserved-data.js";

const LOCAL_DATA_SUFFIX = ".11tydata.js";

/**
 * @typedef {import("#engine/template-config.js").RuntimeConfig} RuntimeConfig
 * @typedef {import("#engine/files.js").Files} Files
 * @typedef {Array<string | Record<string, unknown>>} DirectoryLayers
 */

class TemplateData {
  // A new instance is created on every build, including watch rebuilds.
  /** @type {Promise<Record<string, unknown>> | undefined} */
  #globalData;
  /** @type {Map<string, DirectoryLayers>} */
  #directoryLayers = new Map();
  /** @type {Map<string, Promise<Record<string, unknown>>>} */
  #localData = new Map();

  /**
   * @param {RuntimeConfig} config
   * @param {Files} files
   */
  constructor(config, files) {
    this.config = config;
    this.dirs = config.directories;
    this.inputDir = path.join(this.dirs.input, ".");
    this.files = files;
  }

  /** @param {string} file */
  async #loadModule(file) {
    const value = await importProjectModule(file);
    return typeof value === "function" ? value(this.config.globalData) : value;
  }

  /** @param {string} file */
  #loadJson(file) {
    try {
      return JSON.parse(readFileSync(file, "utf8").trim());
    } catch (error) {
      throw new BuildError(`Having trouble parsing data file ${file}`, error);
    }
  }

  /**
   * @param {Record<string, unknown>} data
   * @param {Set<string>} defaults
   * @param {string} file
   * @param {string} ext
   */
  async #applyGlobalFile(data, defaults, file, ext) {
    if (!file.endsWith(ext)) return;
    const stem = path.relative(this.dirs.data, file).slice(0, -ext.length);
    const keys = stem.split("/");
    if (ext === ".json") {
      setData(data, keys, this.#loadJson(file));
      defaults.add(stem);
    } else {
      const value = await this.#loadModule(file);
      const current = getData(data, keys);
      setData(
        data,
        keys,
        defaults.has(stem) && isPlainObject(current)
          ? mergeData(current, value)
          : value,
      );
    }
    checkReservedData(data, file);
  }

  async #loadGlobalData() {
    const configured = this.config.globalData;
    checkReservedData(configured, CONFIG_FILE);
    const files = await this.files.getGlobalDataFiles();
    // Matching modules (e.g. config.js) override their JSON defaults.
    /** @type {Record<string, unknown>} */
    const data = {};
    /** @type {Set<string>} */
    const defaults = new Set();
    for (const ext of [".json", ".js"]) {
      for (const file of files) {
        await this.#applyGlobalFile(data, defaults, file, ext);
      }
    }
    return mergeData(data, configured);
  }

  getGlobalData() {
    if (!this.#globalData) this.#globalData = this.#loadGlobalData();
    return this.#globalData;
  }

  /**
   * @param {string} dir
   * @returns {DirectoryLayers}
   */
  #layersForDirectory(dir) {
    const cached = this.#directoryLayers.get(dir);
    if (cached) return cached;

    const parent = path.dirname(dir);
    /** @type {DirectoryLayers} */
    let layers =
      dir === this.inputDir || dir === parent
        ? []
        : this.#layersForDirectory(parent);
    // A directory's own file can extend or override its configured defaults.
    const key = path.relative(this.inputDir, dir) || ".";
    const { directoryData } = this.config;
    if (Object.hasOwn(directoryData, key)) {
      layers = layers.concat(
        this.#normalizeLocal(
          directoryData[key],
          `${CONFIG_FILE} directoryData.${key}`,
        ),
      );
    }
    const file = fileKey(
      path.join(dir, path.basename(dir) + LOCAL_DATA_SUFFIX),
    );
    if (dir !== "." && existsSync(file)) layers = layers.concat(file);
    this.#directoryLayers.set(dir, layers);
    return layers;
  }

  /**
   * @param {unknown} data
   * @param {string} file
   * @returns {Record<string, unknown>}
   */
  #normalizeLocal(data, file) {
    if (!isPlainObject(data)) {
      throw new BuildError(`Expected an object from data file ${file}`);
    }
    return TemplateData.cleanupData({ ...data }, file);
  }

  /**
   * @param {string} file
   * @returns {Promise<Record<string, unknown>>}
   */
  #localFile(file) {
    let pending = this.#localData.get(file);
    if (!pending) {
      pending = this.#loadModule(file).then((data) =>
        this.#normalizeLocal(data, file),
      );
      this.#localData.set(file, pending);
    }
    return pending;
  }

  /** @param {string} templatePath */
  async getTemplateDirectoryData(templatePath) {
    const { dir, name } = path.parse(path.normalize(templatePath));
    /** @type {Record<string, unknown>} */
    const data = {};
    for (const layer of this.#layersForDirectory(dir || ".")) {
      mergeData(
        data,
        typeof layer === "string" ? await this.#localFile(layer) : layer,
      );
    }
    // news/news.md shares its sidecar with the directory. Merge it only once.
    if (name !== path.basename(dir)) {
      const sidecar = fileKey(path.join(dir, name + LOCAL_DATA_SUFFIX));
      if (existsSync(sidecar)) mergeData(data, await this.#localFile(sidecar));
    }
    return data;
  }

  /**
   * @param {Record<string, unknown>} data
   * @param {string} file
   */
  static cleanupData(data, file) {
    checkReservedData(data, file);
    return normalizeDataTags(data, file);
  }
}

export default TemplateData;
