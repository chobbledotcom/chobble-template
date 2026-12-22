import { extname } from "node:path";
import { debuglog } from "node:util";

import TemplateCollection from "./TemplateCollection.js";
import { BuildError, pendingContentPage } from "./Errors.js";

const debug = debuglog("chobble:collections");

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

export async function preparePages({ collections, stylesheet }, entries, graph, selected, incremental) {
	const index = new TemplateCollection();
	const published = {};
	const deferred = [];
	const ordered = [];
	let refreshAll = false;

	async function publish(name) {
		try {
			published[name] = Object.hasOwn(collections, name)
				? await collections[name](index)
				: index.getFilteredByTag(name);
		} catch (cause) {
			throw new BuildError(`Error building collection "${name}".`, cause);
		}
		debug("Collection: collections.%s size: %o", name, published[name]?.length);
	}

	for (const entry of graph.order(entries)) {
		if (typeof entry === "string") {
			await publish(entry);
			continue;
		}
		const { data, template, inputPath } = entry;
		data.collections = incremental ? graph.observeCollections(entry, published) : published;
		entry.pages = await generate(inputPath, template.getTemplates(data, deferred));
		const member = data.eleventyExcludeFromCollections !== true;
		// A changed consumer may read any member's body, even if the
		// member's own layout and output don't need rebuilding.
		if (!member && selected && !selected.has(inputPath)) continue;
		// An all-pages paginator must not see itself, but its pages
		// can still belong to the final collection used by bodies.
		if (member && Object.hasOwn(published, "all")) refreshAll = true;
		for (const page of entry.pages) {
			if (member && (page === entry.pages[0] || data.pagination?.addAllPagesToCollections)) index.add(page);
			ordered.push(page);
		}
	}
	if (refreshAll) await publish("all");
	await Promise.all(deferred.map(({ inputPath, finish }) => generate(inputPath, finish())));
	validateOutputs(entries, stylesheet);
	await renderBodies(ordered);
}

async function renderBodies(ready) {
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
		throw new BuildError(
			`Unresolved circular reference in collection content: ${paths.join(", ")}.`,
		);
	}
}

function validateOutputs(entries, stylesheet) {
	const owners = new Map();
	if (stylesheet) owners.set(stylesheet.outputPath, stylesheet.inputPath);
	for (const { inputPath, pages } of entries.values()) {
		for (const { outputPath, url, data } of pages) {
			if (outputPath === false) continue;
			// Check all inputs, including pages that haven't been visited yet.
			if (entries.has(outputPath)) {
				const target = outputPath === inputPath ? "itself" : `an existing template at "${outputPath}"`;
				throw new BuildError(`The template at "${inputPath}" attempted to overwrite ${target}.`);
			}
			if (owners.has(outputPath)) {
				throw new BuildError(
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
