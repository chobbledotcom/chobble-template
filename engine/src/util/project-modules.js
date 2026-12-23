import { registerHooks } from "node:module";
import { relative } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { DependencyMap } from "#engine/util/dependency-map.js";
import { fileKey } from "#engine/util/path-normalizer.js";

/** @param {string} file */
export async function importProjectModule(file) {
  const module = await import(pathToFileURL(file).href);
  if (!("default" in module))
    throw new Error(`Missing default export in ${file}`);
  return module.default;
}

/** @param {string} url */
function projectPath(url) {
  return fileKey(relative(".", fileURLToPath(url)));
}

// Track only the modules reached from project config and data. Resolving first
// lets Node handle package imports (#data/…, #config/…) and re-exports for us.
export class WatchedModules {
  #graph = new DependencyMap();
  /** @type {Map<string, number>} */
  #versions = new Map();
  /** @type {Set<string>} */
  #newFiles = new Set();
  #hooks = registerHooks({
    resolve: (specifier, context, nextResolve) => {
      const result = nextResolve(specifier, context);
      return this.#trackResolve(specifier, context, result);
    },
  });

  /**
   * @param {string} specifier
   * @param {import("node:module").ResolveHookContext} context
   * @param {import("node:module").ResolveFnOutput} result
   */
  #trackResolve(specifier, context, result) {
    if (
      !result.url.startsWith("file:") ||
      result.url.includes("/node_modules/")
    ) {
      return result;
    }
    const parent = this.#resolveParent(specifier, context.parentURL);
    if (parent === false) return result;

    const file = projectPath(result.url);
    if (file.startsWith("../")) return result;
    this.#recordDependency(parent, file);
    return this.#bustCache(result, file);
  }

  /**
   * @param {string} specifier
   * @param {string | undefined} parentURL
   */
  #resolveParent(specifier, parentURL) {
    if (parentURL === import.meta.url) return undefined;
    if (!parentURL?.startsWith("file:")) return false;
    if (!/^(?:\.|#|file:|\/)/.test(specifier)) return false;
    const parent = projectPath(parentURL);
    return this.#graph.has(parent) ? parent : false;
  }

  /**
   * @param {string | undefined} parent
   * @param {string} file
   */
  #recordDependency(parent, file) {
    if (!this.#graph.has(file)) this.#newFiles.add(file);
    if (parent) this.#graph.link(parent, file);
    else this.#graph.ensure(file);
  }

  /**
   * @param {import("node:module").ResolveFnOutput} result
   * @param {string} file
   */
  #bustCache(result, file) {
    const version = this.#versions.get(file);
    if (!version) return result;
    const url = new URL(result.url);
    url.searchParams.set("_cache_bust", String(version));
    return { ...result, url: url.href };
  }

  /** @param {string} file */
  #detachFile(file) {
    this.#versions.set(file, (this.#versions.get(file) ?? 0) + 1);
    const node = this.#graph.get(file);
    if (node) {
      for (const input of node.inputs) {
        this.#graph.get(input)?.consumers.delete(file);
      }
    }
    this.#graph.delete(file);
  }

  /**
   * @param {string} file
   * @param {Set<string>} affected
   */
  #markFile(file, affected) {
    if (this.#graph.has(file)) {
      affected.add(file);
      return;
    }
    const version = this.#versions.get(file);
    if (version !== undefined) this.#versions.set(file, version + 1);
  }

  // ESM caches by URL. Re-import every ancestor of a changed file so that
  // the next build observes its new exports, without re-running unrelated code.
  /** @param {string[]} files */
  invalidate(files) {
    /** @type {Set<string>} */
    const affected = new Set();
    for (const file of files) this.#markFile(file, affected);
    for (const file of affected) this.#graph.addConsumers(file, affected);
    // All importers are being removed too. Only their links to surviving
    // dependencies need detaching before the next resolve records new ones.
    for (const file of affected) this.#detachFile(file);
    return affected;
  }

  files() {
    this.#newFiles.clear();
    return this.#graph.keys();
  }

  takeNewFiles() {
    const files = this.#newFiles;
    if (files.size) this.#newFiles = new Set();
    return files;
  }

  close() {
    this.#hooks.deregister();
  }
}
