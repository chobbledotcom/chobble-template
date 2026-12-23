import { BuildError } from "./Errors.js";

/**
 * @typedef {import("./TemplateConfig.js").RuntimeStylesheet} RuntimeStylesheet
 * @typedef {import("./Util/ConsoleLogger.js").default} ConsoleLogger
 * @typedef {import("./Util/ProjectDirectories.js").default} ProjectDirectories
 * @typedef {import("./Util/TemplateDepGraph.js").TemplateDepGraph} TemplateDepGraph
 * @typedef {(...args: never[]) => unknown} RegistryCallback
 * @typedef {((details?: unknown) => unknown)} HookCallback
 */

/**
 * @param {Record<string, RegistryCallback>} registry
 * @param {string} name
 * @param {unknown} callback
 * @param {string} kind
 */
function register(registry, name, callback, kind) {
  if (typeof callback !== "function") {
    throw new BuildError(`Invalid definition for "${name}" ${kind}.`);
  }
  registry[name] = /** @type {RegistryCallback} */ (callback);
}

// A configuration reload creates a new instance, including its hooks and caches.
export default class UserConfig {
  /** @type {Map<string, HookCallback[]>} */
  #hooks = new Map();
  /** @type {Map<string, string>} */
  templateCache = new Map();
  /** @type {TemplateDepGraph | undefined} */
  usesGraph;
  pathPrefix = "/";
  /** @type {Record<string, (collectionApi: import("./TemplateCollection.js").default) => unknown>} */
  collections = {};
  liquidCache = false;
  /** @type {Record<string, RegistryCallback>} */
  liquidFilters = {};
  /** @type {Record<string, RegistryCallback>} */
  liquidShortcodes = {};
  /** @type {((html: string) => string | Promise<string>) | undefined} */
  transformHtml;
  /** @type {((html: string) => string) | undefined} */
  prefixHtml;
  /** @type {Record<string, unknown>} */
  globalData = Object.create(null);
  /** @type {Record<string, Record<string, unknown>>} */
  directoryData = Object.create(null);
  /** @type {Record<string, string | true>} */
  passthroughCopies = {};
  /** @type {RuntimeStylesheet | undefined} */
  stylesheet;

  /**
   * @param {ProjectDirectories} directories
   * @param {ConsoleLogger} logger
   */
  constructor(directories, logger) {
    this.directories = directories;
    this.logger = logger;
  }

  /**
   * @param {string} name
   * @param {HookCallback} callback
   */
  on(name, callback) {
    let hooks = this.#hooks.get(name);
    if (!hooks) {
      hooks = [];
      this.#hooks.set(name, hooks);
    }
    hooks.push(callback);
  }

  /**
   * @param {string} name
   * @param {unknown} [details]
   */
  async emit(name, details) {
    const hooks = this.#hooks.get(name);
    if (!hooks) return;
    // Hooks added during dispatch start with the next event.
    const count = hooks.length;
    for (let i = 0; i < count; i++) {
      const hook = hooks[i];
      await hook(details);
    }
  }

  /**
   * @param {string} name
   * @param {unknown} callback
   */
  addFilter(name, callback) {
    register(this.liquidFilters, name, callback, "Filter");
  }

  /**
   * @param {string} name
   * @param {unknown} callback
   */
  addShortcode(name, callback) {
    register(this.liquidShortcodes, name, callback, "Shortcode");
  }

  /**
   * @param {string} name
   * @param {unknown} callback
   */
  addCollection(name, callback) {
    if (Object.hasOwn(this.collections, name)) {
      throw new BuildError(
        `config.addCollection(${name}) already exists. Try a different name for your collection.`,
      );
    }
    register(
      /** @type {Record<string, RegistryCallback>} */ (this.collections),
      name,
      callback,
      "Collection",
    );
  }
}
