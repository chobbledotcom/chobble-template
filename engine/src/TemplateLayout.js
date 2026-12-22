import { statSync } from "node:fs";
import { mergeData } from "./Data/Merge.js";

import TemplateContent from "./TemplateContent.js";
import { isTemplate, TEMPLATE_EXTENSIONS } from "./TemplateFileSlug.js";

function resolveLayout(key, config) {
	const path = config.directories.getLayoutPath(key);
	if (isTemplate(path) && statSync(path, { throwIfNoEntry: false })?.isFile()) return path;
	for (const extension of TEMPLATE_EXTENSIONS) {
		const file = `${path}.${extension}`;
		if (statSync(file, { throwIfNoEntry: false })?.isFile()) return file;
	}
	throw new Error(`Layout "${key}" does not exist at ${path}.`);
}

// Keep a Markdown layout from parsing an already rendered Markdown page again.
// https://github.com/11ty/eleventy/issues/3954
const rawStart = "<![CDATA[STARTRAW";
const rawEnd = "ENDRAW]]>";

function layoutFor(key, renderers) {
	const { layouts } = renderers;
	if (!layouts.has(key)) {
		layouts.set(key, new TemplateContent(resolveLayout(key, renderers.config), renderers));
	}
	return layouts.get(key);
}

// Detect cycles by resolved path: "base" and "base.html" can name the same file.
export function layoutChain(key, renderers) {
	const first = layoutFor(key, renderers);
	if (first.chain) return first.chain;

	const seen = new Set();
	const layouts = [];
	const headers = [];
	let layout = first;
	while (layout) {
		if (seen.has(layout.inputPath)) {
			throw new Error(
				`Your layouts have a circular reference, starting at ${key}! The layout at ${layout.inputPath} was specified twice in this layout chain.`,
			);
		}
		seen.add(layout.inputPath);
		layouts.push(layout);
		const header = layout.frontMatter;
		headers.push(header);
		layout = header.layout && layoutFor(header.layout, renderers);
	}
	// Merge parent-first, render child-first.
	const data = mergeData({}, ...headers.reverse());
	delete data.layout;
	return first.chain = { layouts, data };
}

export async function renderLayout(layouts, page) {
	let content = page.templateContent;
	for (const layout of layouts) {
		const wrap = layout.extension === "md" && page.template.extension === "md";
		if (wrap) content = rawStart + content + rawEnd;
		content = await layout.renderBody({ ...page.data, content });
		if (wrap) content = content.replaceAll(rawStart, "").replaceAll(rawEnd, "");
	}
	return content;
}
