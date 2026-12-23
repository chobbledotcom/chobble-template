import { registerHooks } from "node:module";
import { relative } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { DependencyMap } from "./DependencyMap.js";
import { fileKey } from "./PathNormalizer.js";

export async function importProjectModule(file) {
  const module = await import(pathToFileURL(file).href);
  if (!("default" in module))
    throw new Error(`Missing default export in ${file}`);
  return module.default;
}

function projectPath(url) {
  return fileKey(relative(".", fileURLToPath(url)));
}

// Track only the modules reached from project config and data. Resolving first
// lets Node handle package imports (#data/…, #config/…) and re-exports for us.
export class WatchedModules {
  #graph = new DependencyMap();
  #versions = new Map();
  #newFiles = new Set();
  #hooks = registerHooks({
    resolve: (specifier, context, nextResolve) => {
      const result = nextResolve(specifier, context);
      return this.#trackResolve(specifier, context, result);
    },
  });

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

  #resolveParent(specifier, parentURL) {
    if (parentURL === import.meta.url) return undefined;
    if (!parentURL?.startsWith("file:")) return false;
    if (!/^(?:\.|#|file:|\/)/.test(specifier)) return false;
    const parent = projectPath(parentURL);
    return this.#graph.has(parent) ? parent : false;
  }

  #recordDependency(parent, file) {
    if (!this.#graph.has(file)) this.#newFiles.add(file);
    if (parent) this.#graph.link(parent, file);
    else this.#graph.ensure(file);
  }

  #bustCache(result, file) {
    const version = this.#versions.get(file);
    if (!version) return result;
    const url = new URL(result.url);
    url.searchParams.set("_cache_bust", String(version));
    return { ...result, url: url.href };
  }

  #detachFile(file) {
    this.#versions.set(file, (this.#versions.get(file) ?? 0) + 1);
    for (const input of this.#graph.get(file).inputs) {
      this.#graph.get(input)?.consumers.delete(file);
    }
    this.#graph.delete(file);
  }

  // ESM caches by URL. Re-import every ancestor of a changed file so that
  // the next build observes its new exports, without re-running unrelated code.
  invalidate(files) {
    const affected = new Set();
    for (const file of files) {
      if (this.#graph.has(file)) affected.add(file);
      else if (this.#versions.has(file)) {
        this.#versions.set(file, this.#versions.get(file) + 1);
      }
    }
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
