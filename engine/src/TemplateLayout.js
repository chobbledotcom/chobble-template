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

class TemplateLayout extends TemplateContent {
	#chain;
	#source;

	constructor(key, renderers) {
		super(resolveLayout(key, renderers.config), renderers);
		this.key = key;
	}

	static getTemplate(key, renderers) {
		const { layouts } = renderers;
		if (!layouts.has(key)) layouts.set(key, new TemplateLayout(key, renderers));
		return layouts.get(key);
	}

	// Resolve once, merge parent-first, render child-first. Detect cycles by
	// resolved path because "base" and "base.html" can name the same file.
	#resolve() {
		const seen = new Set();
		const layouts = [];
		const frontMatter = [];
		let layout = this;
		while (layout) {
			if (seen.has(layout.inputPath)) {
				throw new Error(
					`Your layouts have a circular reference, starting at ${this.key}! The layout at ${layout.inputPath} was specified twice in this layout chain.`,
				);
			}
			seen.add(layout.inputPath);
			layouts.push(layout);
			const { data } = layout.#source ??= layout.read();
			frontMatter.push(data);
			layout = data.layout ? TemplateLayout.getTemplate(data.layout, this.renderers) : null;
		}
		const data = mergeData({}, ...frontMatter.reverse());
		delete data.layout;
		return { layouts, data };
	}

	getData() {
		return (this.#chain ??= this.#resolve()).data;
	}

	async renderLayoutPageEntry(pageEntry) {
		const { layouts } = this.#chain ??= this.#resolve();
		let content = pageEntry.templateContent;
		for (const layout of layouts) {
			const { content: source } = layout.#source;
			const render = layout.compile(source);
			const wrap = layout.extension === "md" && pageEntry.page.templateSyntax.endsWith("md");
			if (wrap) content = rawStart + content + rawEnd;
			content = await render({ ...pageEntry.data, content });
			if (wrap) content = content.replaceAll(rawStart, "").replaceAll(rawEnd, "");
		}
		// Collection items keep the unwrapped body.
		return content;
	}
}

export default TemplateLayout;
