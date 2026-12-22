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

// Collection-dependent fields finish later, but failures in either phase
// belong to the same page and can be corrected while the watcher is running.
async function generate(inputPath, result) {
	try {
		return await result;
	} catch (cause) {
		throw new BuildError(`Error generating template page(s) for ${inputPath}.`, cause);
	}
}

class TemplateMap {
	collection = new TemplateCollection();
	collectionsData = {};
	#deferred = [];

	constructor(config) {
		this.config = config;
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
		entry.pages = await generate(inputPath, template.getTemplates(data, this.#deferred));

		if (data.eleventyExcludeFromCollections === true) return false;
		// Collections retain the live page entries, including their body getters.
		for (const page of entry.pages) {
			this.collection.add(page);
			if (!data.pagination?.addAllPagesToCollections) break;
		}
		return true;
	}

	async cache(entries, graph, selected, incremental) {
		const ordered = [];
		let refreshAll = false;
		for (const entry of graph.order(entries)) {
			if (typeof entry === "string") {
				await this.#setCollection(entry);
				continue;
			}
			entry.data.collections = incremental
				? graph.observeCollections(entry, this.collectionsData)
				: this.collectionsData;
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
		await Promise.all(this.#deferred.map(({ inputPath, finish }) => generate(inputPath, finish())));
		this.#validateOutputs(entries);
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

	#validateOutputs(entries) {
		const owners = new Map();
		const { stylesheet } = this.config;
		if (stylesheet) owners.set(stylesheet.outputPath, stylesheet.inputPath);
		for (const { inputPath, pages } of entries.values()) {
			for (const { outputPath, url, data } of pages) {
				if (outputPath === false) continue;
				// Check all inputs, including pages that haven't been visited yet.
				if (entries.has(outputPath)) {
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
