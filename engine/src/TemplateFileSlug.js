import { posix as path } from "node:path";
import { stripDotSlash } from "./Util/PathNormalizer.js";

// Also the lookup order for shorthand layouts.
export const TEMPLATE_EXTENSIONS = Object.freeze(["html", "liquid", "md"]);
export const isTemplate = (file) => TEMPLATE_EXTENSIONS.includes(path.extname(file).slice(1).toLowerCase());

const stripDate = (slug) => slug.replace(/^.*?\d{4}-\d{2}-\d{2}-/, "");

export function templateFileInfo(inputPath, input) {
	const relative = inputPath.startsWith(input) ? inputPath.slice(input.length) : stripDotSlash(inputPath);
	const { dir, name } = path.parse(relative);
	const slug = stripDate(name);
	// Index pages inherit the directory slug, but retain /index in the stem.
	return {
		dir,
		name,
		fileSlug: slug === "index" ? stripDate(path.basename(dir)) : slug,
		filePathStem: "/" + path.join(dir, slug),
	};
}
