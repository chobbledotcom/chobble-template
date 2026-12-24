import { BuildError } from "#engine/errors.js";
import { getOrCreate } from "#engine/util/helpers.js";

/**
 * @typedef {import("#engine/template-config.js").RuntimeStylesheet} RuntimeStylesheet
 * @typedef {import("#engine/util/console-logger.js").default} ConsoleLogger
 * @typedef {import("#engine/util/project-directories.js").default} ProjectDirectories
 * @typedef {import("#engine/util/template-dep-graph.js").TemplateDepGraph} TemplateDepGraph
 * @typedef {(...args: never[]) => unknown} RegistryCallback
 * @typedef {((details?: unknown) => unknown)} HookCallback
 */

/** @param {unknown} callback @returns {RegistryCallback} */
const asRegistryCallback = (callback) =>
  /** @type {RegistryCallback} */ (callback);

/** @param {unknown} registry @returns {Record<string, RegistryCallback>} */
const asCollectionRegistry = (registry) =>
  /** @type {Record<string, RegistryCallback>} */ (registry);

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
  registry[name] = asRegistryCallback(callback);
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
  /** @type {Record<string, (collectionApi: import("#engine/template-collection.js").default) => unknown>} */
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
    const hooks = getOrCreate(this.#hooks, name, () => []);
    this.#hooks.set(name, [...hooks, callback]);
  }

  /**
   * @param {string} name
   * @param {unknown} [details]
   */
  async emit(name, details) {
    const hooks = this.#hooks.get(name);
    if (!hooks) return;
    // Hooks added during dispatch start with the next event.
    for (const hook of hooks) {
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
      asCollectionRegistry(this.collections),
      name,
      callback,
      "Collection",
    );
  }
}
