import { statSync } from "node:fs";
import { mergeData } from "./Data/Merge.js";

import TemplateContent from "./TemplateContent.js";

function resolveLayout(key, extensionMap) {
	const { config } = extensionMap;
	const { directories } = config;
	const name = config.layoutAliases[key] || key;
	const lookup = (file) => {
		const path = directories.getLayoutPath(file);
		if (statSync(path, { throwIfNoEntry: false })?.isFile()) return path;
	};

	const exact = lookup(name);
	if (exact) return exact;
	for (const file of extensionMap.getFileList(name)) {
		const path = lookup(file);
		if (path) return path;
	}

	const path = directories.getLayoutPath(name);
	throw new Error(`You’re trying to use a layout that does not exist: ${path} (via \`layout: ${key}\`)`);
}

// Keep a Markdown layout from parsing an already rendered Markdown page again.
// https://github.com/11ty/eleventy/issues/3954
const rawStart = "<![CDATA[STARTRAW";
const rawEnd = "ENDRAW]]>";

class TemplateLayout extends TemplateContent {
	#chain;
	#source;
	#compiled;

	constructor(key, extensionMap) {
		super(resolveLayout(key, extensionMap), extensionMap);
		this.key = key;
	}

	static getTemplate(key, extensionMap) {
		const { layouts } = extensionMap;
		if (!layouts.has(key)) layouts.set(key, new TemplateLayout(key, extensionMap));
		return layouts.get(key);
	}

	// Resolve once, merge parent-first, render child-first. Detect cycles by
	// resolved path because different aliases can point at the same file.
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
			layout = data.layout ? TemplateLayout.getTemplate(data.layout, this.extensionMap) : null;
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
			const render = await (layout.#compiled ??= layout.compile(source));
			const wrap = layout.templateRender.extension === "md" && pageEntry.page.templateSyntax.endsWith("md");
			if (wrap) content = rawStart + content + rawEnd;
			content = await render({ ...pageEntry.data, content });
			if (wrap) content = content.replaceAll(rawStart, "").replaceAll(rawEnd, "");
		}
		// Collection items keep the unwrapped body.
		return content;
	}
}

export default TemplateLayout;
