import { registerHooks } from "node:module";
import { relative } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { TemplatePath } from "@11ty/eleventy-utils";
import { DepGraph } from "dependency-graph";

export async function importProjectModule(file) {
	const module = await import(pathToFileURL(file).href);
	if (!("default" in module)) throw new Error(`Missing default export in ${file}`);
	return module.default;
}

function projectPath(url) {
	return TemplatePath.standardizeFilePath(relative(".", fileURLToPath(url)));
}

// Track only the modules reached from project config and data. Resolving first
// lets Node handle package imports (#data/…, #config/…) and re-exports for us.
export class WatchedModules {
	#graph = new DepGraph({ circular: true });
	#versions = new Map();
	#newFiles = new Set();
	#hooks = registerHooks({
		resolve: (specifier, context, nextResolve) => {
			const result = nextResolve(specifier, context);
			if (!result.url.startsWith("file:") || result.url.includes("/node_modules/")) return result;
			const root = context.parentURL === import.meta.url;
			let parent;
			if (!root) {
				if (!context.parentURL?.startsWith("file:")) return result;
				if (!/^(?:\.|#|file:|\/)/.test(specifier)) return result;
				parent = projectPath(context.parentURL);
				if (!this.#graph.hasNode(parent)) return result;
			}

			const file = projectPath(result.url);
			if (file.startsWith("../")) return result;
			if (!this.#graph.hasNode(file)) {
				this.#graph.addNode(file);
				this.#newFiles.add(file);
			}
			if (parent) this.#graph.addDependency(parent, file);

			const version = this.#versions.get(file);
			if (!version) return result;
			const url = new URL(result.url);
			url.searchParams.set("_cache_bust", String(version));
			return { ...result, url: url.href };
		},
	});

	// ESM caches by URL. Re-import every ancestor of a changed file so that
	// the next build observes its new exports, without re-running unrelated code.
	invalidate(files) {
		const affected = new Set();
		for (const file of files) {
			if (!this.#graph.hasNode(file)) continue;
			affected.add(file);
			for (const parent of this.#graph.dependantsOf(file)) affected.add(parent);
		}
		for (const file of affected) {
			this.#versions.set(file, (this.#versions.get(file) ?? 0) + 1);
			this.#graph.removeNode(file);
		}
		return affected;
	}

	files() {
		this.#newFiles.clear();
		return this.#graph.overallOrder();
	}

	takeNewFiles() {
		const files = Array.from(this.#newFiles);
		this.#newFiles.clear();
		return files;
	}

	close() {
		this.#hooks.deregister();
	}
}
