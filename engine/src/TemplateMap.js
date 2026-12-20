import { isPlainObject, TemplatePath } from "@11ty/eleventy-utils";

import TemplateCollection from "./TemplateCollection.js";
import ErrorUtil from "./Errors/ErrorUtil.js";
import UsingCircularTemplateContentReferenceError from "./Errors/UsingCircularTemplateContentReferenceError.js";
import DuplicatePermalinkOutputError from "./Errors/DuplicatePermalinkOutputError.js";
import { createDebug } from "./Util/DebugLogUtil.js";

const debug = createDebug("TemplateMap");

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

	constructor(entries, userConfig) {
		this.map = entries;
		this.userConfig = userConfig;
		for (const entry of entries) {
			entry.data.collections = this.collectionsData;
			this.inputPathMap.set(entry.inputPath, entry);
		}
	}

	async #setCollection(name) {
		const configured = this.userConfig.getCollections();
		const items = Object.hasOwn(configured, name)
			? await configured[name](this.collection)
			: this.collection.getFilteredByTag(name);
		this.collectionsData[name] = items;
		debug("Collection: collections.%s size: %o", name, items?.length);
	}

	async #initDependencyMapEntry(map) {
		try {
			map._pages = await map.template.getTemplates(map.data);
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
		await this.resolveRemainingComputedData();
		await this.populateContentDataInMap(ordered);
		this.populateCollectionsWithContent();
		this.checkForDuplicatePermalinks();
		this.checkForMissingFileExtensions();
	}

	async populateContentDataInMap(orderedMap) {
		const deferred = [];
		const concurrency = this.userConfig.getConcurrency();
		const render = async (entry) => {
			for (const page of entry._pages) {
				page.templateContent = await page.template.renderPageEntryWithoutLayout(page);
			}
		};

		// Body references to other pages are not declared pagination dependencies.
		// Retry those reads once after the rest of the collection has rendered.
		const firstPass = async (entry) => {
			try {
				await render(entry);
			} catch (error) {
				if (!ErrorUtil.isPrematureTemplateContentError(error)) throw error;
				for (const page of entry._pages) page.template.resetCaches({ render: true });
				deferred.push(entry);
			}
		};
		for (let i = 0; i < orderedMap.length; i += concurrency) {
			await Promise.all(orderedMap.slice(i, i + concurrency).map(firstPass));
		}
		for (const entry of deferred) {
			try {
				await render(entry);
			} catch (error) {
				if (!ErrorUtil.isPrematureTemplateContentError(error)) throw error;
				throw new UsingCircularTemplateContentReferenceError(
					`${entry.inputPath} contains a circular reference (using collections) to its own templateContent.`,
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
				if (entry) {
					let index = item.pageNumber || 0;
					let content = entry._pages[index]._templateContent;
					if (content !== undefined) {
						item.templateContent = content;
					}
				}
			}
		}
	}

	async resolveRemainingComputedData() {
		let promises = [];
		for (let entry of this.map) {
			for (let pageEntry of entry._pages) {
				if (pageEntry.data.eleventyComputed !== undefined) {
					promises.push(pageEntry.template.resolveRemainingComputedData(pageEntry.data));
				}
			}
		}
		return Promise.all(promises);
	}

	#onEachPage(callback) {
		for (let template of this.map) {
			for (let page of template._pages) {
				callback(page, template);
			}
		}
	}

	checkForDuplicatePermalinks() {
		let inputs = {};
		let outputPaths = {};
		let warnings = {};
		this.#onEachPage((page, template) => {
			if (page.outputPath === false || page.url === false) {
				// do nothing (also serverless)
			} else {
				// Make sure output doesn’t overwrite input (e.g. --input=. --output=.)
				// Related to https://github.com/11ty/eleventy/issues/3327
				if (page.outputPath === page.inputPath) {
					throw new DuplicatePermalinkOutputError(
						`The template at "${page.inputPath}" attempted to overwrite itself.`,
					);
				} else if (inputs[page.outputPath]) {
					throw new DuplicatePermalinkOutputError(
						`The template at "${page.inputPath}" attempted to overwrite an existing template at "${page.outputPath}".`,
					);
				}
				inputs[page.inputPath] = true;

				if (!outputPaths[page.outputPath]) {
					outputPaths[page.outputPath] = [template.inputPath];
				} else {
					warnings[page.outputPath] = `Output conflict: multiple input files are writing to \`${
						page.outputPath
					}\`. Use distinct \`permalink\` values to resolve this conflict.
  1. ${template.inputPath}
${outputPaths[page.outputPath]
	.map(function (inputPath, index) {
		return `  ${index + 2}. ${inputPath}\n`;
	})
	.join("")}
`;
					outputPaths[page.outputPath].push(template.inputPath);
				}
			}
		});

		let warningList = Object.values(warnings);
		if (warningList.length) {
			// throw one at a time
			throw new DuplicatePermalinkOutputError(warningList[0]);
		}
	}

	checkForMissingFileExtensions() {
		// disabled in config
		if (this.userConfig?.errorReporting?.allowMissingExtensions === true) {
			return;
		}

		this.#onEachPage((page) => {
			if (
				page.outputPath === false ||
				page.url === false ||
				page.data.eleventyAllowMissingExtension ||
				EXTENSIONLESS_URL_ALLOWLIST.some((url) => page.url.endsWith(url))
			) {
				// do nothing (also serverless)
			} else {
				if (TemplatePath.getExtension(page.outputPath) === "") {
					let e =
						new Error(`The template at '${page.inputPath}' attempted to write to '${page.outputPath}'${page.data.permalink ? ` (via \`permalink\` value: '${page.data.permalink}')` : ""}, which is a target on the file system that does not include a file extension.

You *probably* want to add a file extension to your permalink so that hosts will know how to correctly serve this file to web browsers. Without a file extension, this file may not be reliably deployed without additional hosting configuration (it won’t have a mime type) and may also cause local development issues if you later attempt to write to a subdirectory of the same name.

Learn more: https://v3.11ty.dev/docs/permalinks/#trailing-slashes

This is usually but not *always* an error so if you’d like to disable this error message, add \`eleventyAllowMissingExtension: true\` somewhere in the data cascade for this template or use \`$config.configureErrorReporting({ allowMissingExtensions: true });\` to disable this feature globally.`);
					e.skipOriginalStack = true;
					throw e;
				}
			}
		});
	}
}

export default TemplateMap;
