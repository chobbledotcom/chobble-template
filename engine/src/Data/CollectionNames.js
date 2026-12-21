import { inspect } from "node:util";

/** @param {unknown} tags @param {string} [file] */
export function pageTags(tags, file) {
	if (!tags) return [];
	if (typeof tags === "string") return tags.split(",");
	if (Array.isArray(tags)) return tags;
	const source = file ? ` in template: ${file}` : "";
	throw new Error(`String or Array expected for \`tags\`${source}. Received: ${inspect(tags, { depth: null })}`);
}

/** @param {unknown} tags @param {string} file */
export function normalizePageTags(tags, file) {
	return [...new Set(pageTags(tags, file).map(String))];
}
