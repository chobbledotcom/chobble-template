import { BuildError } from "./Errors.js";

function register(registry, name, callback, kind) {
  if (typeof callback !== "function") {
    throw new BuildError(`Invalid definition for "${name}" ${kind}.`);
  }
  registry[name] = callback;
}

// A configuration reload creates a new instance, including its hooks and caches.
export default class UserConfig {
  #hooks = new Map();
  templateCache = new Map();
  usesGraph;
  pathPrefix = "/";
  collections = {};
  liquidCache = false;
  liquidFilters = {};
  liquidShortcodes = {};
  transformHtml;
  globalData = Object.create(null);
  directoryData = Object.create(null);
  passthroughCopies = {};
  stylesheet;

  constructor(directories, logger) {
    this.directories = directories;
    this.logger = logger;
  }

  on(name, callback) {
    if (!this.#hooks.has(name)) this.#hooks.set(name, []);
    this.#hooks.get(name).push(callback);
  }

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

  addFilter(name, callback) {
    register(this.liquidFilters, name, callback, "Filter");
  }

  addShortcode(name, callback) {
    register(this.liquidShortcodes, name, callback, "Shortcode");
  }

  addCollection(name, callback) {
    if (Object.hasOwn(this.collections, name)) {
      throw new BuildError(
        `config.addCollection(${name}) already exists. Try a different name for your collection.`,
      );
    }
    register(this.collections, name, callback, "Collection");
  }
}
