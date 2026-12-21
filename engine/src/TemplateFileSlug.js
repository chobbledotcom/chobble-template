import { posix as path } from "node:path";
import { stripDotSlash } from "./Util/PathNormalizer.js";

const stripDate = (slug) => slug.replace(/^.*?\d{4}-\d{2}-\d{2}-/, "");

export function templateFileInfo(inputPath, extensionMap) {
	const { input } = extensionMap.config.directories;
	const relative = inputPath.startsWith(input) ? inputPath.slice(input.length) : stripDotSlash(inputPath);
	const { dir, base } = path.parse(relative);
	const name = extensionMap.removeTemplateExtension(base);
	const slug = stripDate(name);
	// Index pages inherit the directory slug, but retain /index in the stem.
	return {
		dir,
		name,
		fileSlug: slug === "index" ? stripDate(path.basename(dir)) : slug,
		filePathStem: "/" + path.join(dir, slug),
	};
}
