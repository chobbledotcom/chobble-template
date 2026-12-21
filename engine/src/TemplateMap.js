import { extname } from "node:path";
import { debuglog } from "node:util";

import TemplateCollection from "./TemplateCollection.js";
import { BuildError, pendingContentPage } from "./Errors.js";

const debug = debuglog("chobble:collections");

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

	constructor(entries, config, tracking) {
		this.config = config;
		for (const entry of entries) {
			entry.data.collections = tracking
				? tracking.observeCollections(entry, this.collectionsData)
				: this.collectionsData;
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

	async #collect(entry) {
		const { data, template, inputPath } = entry;
		try {
			entry.pages = await template.getTemplates(data, this.#deferred);
		} catch (cause) {
			throw new Error(`Error generating template page(s) for ${inputPath}.`, { cause });
		}

		if (data.eleventyExcludeFromCollections === true) return false;
		// Collections retain the live page entries, including their body getters.
		for (const page of entry.pages) {
			this.collection.add(page);
			if (!data.pagination?.addAllPagesToCollections) break;
		}
		return true;
	}

	async cache(graph, selected) {
		const ordered = [];
		let refreshAll = false;
		for (const entry of graph.order(this.inputPathMap)) {
			if (typeof entry === "string") {
				await this.#setCollection(entry);
				continue;
			}
			const member = await this.#collect(entry);
			// An all-pages paginator must not see itself, but its generated pages
			// can still belong to the final collection used when rendering bodies.
			if (member && Object.hasOwn(this.collectionsData, "all")) refreshAll = true;
			// A changed consumer may read any member's body, even if the
			// member's own layout and output don't need rebuilding.
			if (member || !selected || selected.has(entry.inputPath)) {
				for (const page of entry.pages) ordered.push(page);
			}
		}
		if (refreshAll) await this.#setCollection("all");
		await Promise.all(this.#deferred.map((finish) => finish()));
		this.#validateOutputs();
		await this.#renderBodies(ordered);
	}

	async #renderBodies(ready) {
		// Body dependencies are discovered during rendering. Wake only the
		// readers of a completed page, including later pages of the same input.
		const waiting = new Map();
		for (const page of ready) {
			try {
				const body = page.template.renderBody(page.data);
				page.templateContent = typeof body === "string" ? body : await body;
			} catch (error) {
				const dependency = pendingContentPage(error);
				if (!dependency) throw error;
				if (!waiting.has(dependency)) waiting.set(dependency, []);
				waiting.get(dependency).push(page);
				continue;
			}
			const readers = waiting.get(page);
			if (readers) {
				waiting.delete(page);
				for (const reader of readers) ready.push(reader);
			}
		}

		if (waiting.size) {
			const paths = Array.from(waiting.keys(), (page) => page.inputPath);
			throw new UsingCircularTemplateContentReferenceError(
				`Unresolved circular reference in collection content: ${paths.join(", ")}.`,
			);
		}
	}

	#validateOutputs() {
		const owners = new Map();
		const { stylesheet } = this.config;
		if (stylesheet) owners.set(stylesheet.outputPath, stylesheet.inputPath);
		for (const { inputPath, pages } of this.inputPathMap.values()) {
			for (const { outputPath, url, data } of pages) {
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
