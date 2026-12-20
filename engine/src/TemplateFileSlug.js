import path from "node:path";
import { TemplatePath } from "@11ty/eleventy-utils";

const stripDate = (slug) => slug.replace(/^.*?\d{4}-\d{2}-\d{2}-/, "");

export function templateFileInfo(inputPath, extensionMap) {
	const { input } = extensionMap.templateConfig.directories;
	const relative = input ? TemplatePath.stripLeadingSubPath(inputPath, input) : inputPath;
	const { dir, base } = path.parse(TemplatePath.stripLeadingDotSlash(relative));
	const name = extensionMap.removeTemplateExtension(base);
	const slug = stripDate(name);
	// Index pages inherit the directory slug, but retain /index in the stem.
	return {
		dir,
		name,
		fileSlug: slug === "index" ? stripDate(path.basename(dir)) : slug,
		filePathStem: "/" + TemplatePath.join(dir, slug),
	};
}
