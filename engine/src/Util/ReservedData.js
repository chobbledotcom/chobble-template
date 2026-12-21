import { isPlainObject } from "../Data/Merge.js";

const pageFields = [
	"date", "inputPath", "fileSlug", "filePathStem", "url", "outputPath",
];

export function checkReservedData(data, source) {
	if ("templateEngineOverride" in data) {
		throw new TypeError(`Unsupported templateEngineOverride in ${source}; syntax is determined by the file extension.`);
	}
	const reserved = [];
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
