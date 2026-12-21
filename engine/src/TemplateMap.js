import { extname } from "node:path";
import { isPlainObject } from "./Data/Merge.js";

import TemplateCollection from "./TemplateCollection.js";
import { BuildError, isPrematureContentError } from "./Errors.js";
import { createDebug } from "./Util/DebugLogUtil.js";

const debug = createDebug("TemplateMap");

class UsingCircularTemplateContentReferenceError extends BuildError {}
class DuplicatePermalinkOutputError extends BuildError {}

// These template URL filenames are allowed to exclude file extensions
const EXTENSIONLESS_URL_ALLOWLIST = [
	"/_redirects", // Netlify specific
	"/.htaccess", // Apache
	"/_headers", // Cloudflare
];

class TemplateMap {
	collection = new TemplateCollection();
	collectionsData = {};
	inputPathMap = new Map();
	#deferred = [];

	constructor(entries, config) {
		this.map = entries;
		this.config = config;
		for (const entry of entries) {
			entry.data.collections = this.collectionsData;
			this.inputPathMap.set(entry.inputPath, entry);
		}
	}

	async #setCollection(name) {
		const configured = this.config.collections;
		const items = Object.hasOwn(configured, name)
			? await configured[name](this.collection)
			: this.collection.getFilteredByTag(name);
		this.collectionsData[name] = items;
		debug("Collection: collections.%s size: %o", name, items?.length);
	}

	async #initDependencyMapEntry(map) {
		try {
			map._pages = await map.template.getTemplates(map.data, this.#deferred);
		} catch (e) {
			throw new Error("Error generating template page(s) for " + map.inputPath + ".", { cause: e });
		}

		if (map.data.eleventyExcludeFromCollections === true) return;
		for (const page of map._pages) {
			this.collection.add(page);
			if (!map.data.pagination?.addAllPagesToCollections) break;
		}
	}

	async cache(graph) {
		const ordered = [];
		let refreshAll = false;
		for (const entry of graph.order(this.inputPathMap)) {
			if (typeof entry === "string") {
				await this.#setCollection(entry);
				continue;
			}
			await this.#initDependencyMapEntry(entry);
			// An all-pages paginator must not see itself, but its generated pages
			// can still belong to the final collection used when rendering bodies.
			if (Object.hasOwn(this.collectionsData, "all") && entry.data.eleventyExcludeFromCollections !== true) {
				refreshAll = true;
			}
			if (entry.template.renderMode !== "skip") ordered.push(entry);
		}
		if (refreshAll) await this.#setCollection("all");
		await Promise.all(this.#deferred.map((finish) => finish()));
		this.#validateOutputs();
		await this.populateContentDataInMap(ordered);
		this.populateCollectionsWithContent();
	}

	async populateContentDataInMap(orderedMap) {
		const deferred = [];
		const { concurrency } = this.config;
		const render = async (page) => {
			page.templateContent = await page.template.render(page.rawInput, page.data);
		};

		// Body references are not declared pagination dependencies. Retry only
		// the pages that read content too early, not their successful siblings.
		const firstPass = async (entry) => {
			for (const page of entry._pages) {
				try {
					await render(page);
				} catch (error) {
					if (!isPrematureContentError(error)) throw error;
					deferred.push(page);
				}
			}
		};
		for (let i = 0; i < orderedMap.length; i += concurrency) {
			await Promise.all(orderedMap.slice(i, i + concurrency).map(firstPass));
		}
		for (const page of deferred) {
			try {
				await render(page);
			} catch (error) {
				if (!isPrematureContentError(error)) throw error;
				throw new UsingCircularTemplateContentReferenceError(
					`${page.inputPath} contains a circular reference (using collections) to its own templateContent.`,
				);
			}
		}
	}

	populateCollectionsWithContent() {
		for (let collectionName in this.collectionsData) {
			// skip custom collections set in configuration files that have arbitrary types
			if (!Array.isArray(this.collectionsData[collectionName])) {
				continue;
			}

			for (let item of this.collectionsData[collectionName]) {
				// skip custom collections set in configuration files that have arbitrary types
				if (!isPlainObject(item) || !("inputPath" in item)) {
					continue;
				}

				const entry = this.inputPathMap.get(item.inputPath);
				if (!entry) continue;
				const page = entry._pages[item.pageNumber || 0];
				if (page !== item && page._templateContent !== undefined) {
					item.templateContent = page._templateContent;
				}
			}
		}
	}

	#validateOutputs() {
		const owners = new Map();
		for (const { inputPath, _pages } of this.map) {
			for (const { outputPath, url, data } of _pages) {
				if (outputPath === false) continue;
				// Check all inputs, including pages that haven't been visited yet.
				if (this.inputPathMap.has(outputPath)) {
					const target = outputPath === inputPath ? "itself" : `an existing template at "${outputPath}"`;
					throw new DuplicatePermalinkOutputError(`The template at "${inputPath}" attempted to overwrite ${target}.`);
				}
				if (owners.has(outputPath)) {
					throw new DuplicatePermalinkOutputError(
						`Output conflict: "${owners.get(outputPath)}" and "${inputPath}" both write to "${outputPath}". Use distinct permalink values.`,
					);
				}
				owners.set(outputPath, inputPath);
				if (
					!this.config.errorReporting.allowMissingExtensions &&
					!data.eleventyAllowMissingExtension &&
					extname(outputPath).length < 2 &&
					!EXTENSIONLESS_URL_ALLOWLIST.some((suffix) => url.endsWith(suffix))
				) {
					throw new BuildError(
						`The output "${outputPath}" for "${inputPath}" has no file extension. ` +
						"Add an extension or a trailing slash to the permalink, or set eleventyAllowMissingExtension: true.",
					);
				}
			}
		}
	}
}

export default TemplateMap;
