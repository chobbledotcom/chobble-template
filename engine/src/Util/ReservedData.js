import { isPlainObject } from "../Data/Merge.js";

const pageFields = [
	"date", "inputPath", "fileSlug", "filePathStem", "outputFileExtension",
	"templateSyntax", "url", "outputPath", "rawInput",
];

// Only the merged page can contain the engine's own frozen metadata.
export function checkReservedData(data, source, metadata) {
	if ("templateEngineOverride" in data) {
		throw new TypeError(`Unsupported templateEngineOverride in ${source}; syntax is determined by the file extension.`);
	}
	const reserved = [];
	if ("eleventy" in data && (!metadata || data.eleventy !== metadata)) reserved.push("eleventy");
	if ("content" in data) reserved.push("content");
	if ("collections" in data) reserved.push("collections");
	if ("page" in data) {
		if (!isPlainObject(data.page)) {
			reserved.push("page");
		} else {
			for (const key of pageFields) {
				if (key in data.page) reserved.push(`page.${key}`);
			}
		}
	}
	if (reserved.length) {
		throw new TypeError(`Cannot override reserved template data: ${reserved.join(", ")} (source: ${source}).`);
	}
}
