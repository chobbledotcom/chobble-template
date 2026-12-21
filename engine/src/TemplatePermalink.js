import { isAbsolute, posix as path } from "node:path";
import { fileKey, normalizeSeparators } from "./Util/PathNormalizer.js";

// Only default routes need a numbered directory. Authored permalinks already
// have access to the pagination alias and page number.
export function defaultPermalink(dir, name, pageNumber, extension = "html") {
	const part = pageNumber ? String(pageNumber) : "";
	if (extension !== "html") return path.join(dir, part, `${name}.${extension}`);

	const folder = name === "index" || name === path.basename(dir) ? "" : name;
	return path.join(dir, folder, part, "index.html");
}

export function outputLocations(permalink, outputDir) {
	if (permalink === false) return { url: false, outputPath: false };
	if (typeof permalink !== "string" || !permalink) {
		throw new Error("Expected a non-empty permalink string or false.");
	}

	const link = permalink.endsWith("/") ? `${permalink}index.html` : permalink;
	const file = path.normalize(normalizeSeparators(link).replace(/^\/+/, ""));
	if (file === ".." || file.startsWith("../") || isAbsolute(file)) {
		throw new Error(`Permalink must stay inside the output directory: ${permalink}`);
	}
	return {
		url: `/${file}`.replace(/\/index(?:\.html)?$/, "/"),
		outputPath: fileKey(path.join(outputDir, file)),
	};
}
