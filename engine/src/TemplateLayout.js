import { Merge, TemplatePath } from "@11ty/eleventy-utils";

import TemplateContent from "./TemplateContent.js";

function resolveLayout(key, extensionMap) {
	const { config, templateConfig } = extensionMap;
	const { directories, existsCache } = templateConfig;
	const name = config.layoutAliases[key] || key;
	const lookup = (file) => {
		const path = directories.getLayoutPath(file);
		if (existsCache.exists(path) && !existsCache.isDirectory(path)) return path;
	};

	const exact = lookup(name);
	if (exact) return exact;
	if (config.layoutResolution) {
		for (const file of extensionMap.getFileList(name)) {
			const path = lookup(file);
			if (path) return path;
		}
	}

	const path = TemplatePath.join(directories.layouts || directories.includes, key);
	throw new Error(`You’re trying to use a layout that does not exist: ${path} (via \`layout: ${key}\`)`);
}

// https://github.com/11ty/eleventy/issues/3954
class CdataWrapper {
	static PREFIX = "<![CDATA[STARTRAW";
	static POSTFIX = "ENDRAW]]>";

	constructor(pageTemplateSyntax = "", layoutTemplateSyntax = "") {
		this.isEligible = CdataWrapper.isEligible(pageTemplateSyntax, layoutTemplateSyntax);
	}

	// Markdown in Markdown layout only
	static isEligible(templateSyntax, layoutTemplateSyntax) {
		return (
			templateSyntax.split(",").includes("md") && layoutTemplateSyntax.split(",").includes("md")
		);
	}

	wrap(content) {
		if (this.isEligible) {
			return CdataWrapper.PREFIX + content + CdataWrapper.POSTFIX;
		}
		return content;
	}

	unwrap(content) {
		if (this.isEligible) {
			return content.replaceAll(CdataWrapper.PREFIX, "").replaceAll(CdataWrapper.POSTFIX, "");
		}

		return content;
	}
}

class TemplateLayout extends TemplateContent {
	#chain;
	#source;
	#compiled;

	constructor(key, extensionMap) {
		super(resolveLayout(key, extensionMap), extensionMap);
		this.key = key;
	}

	static getTemplate(key, extensionMap) {
		if (!extensionMap.config.useTemplateCache) return new TemplateLayout(key, extensionMap);
		const { layouts } = extensionMap;
		if (!layouts.has(key)) layouts.set(key, new TemplateLayout(key, extensionMap));
		return layouts.get(key);
	}

	// Resolve once, merge parent-first, render child-first. Detect cycles by
	// resolved path because different aliases can point at the same file.
	async #resolve() {
		const seen = new Set();
		const layouts = [];
		const frontMatter = [];
		const key = this.config.keys.layout;
		let layout = this;
		while (layout) {
			if (seen.has(layout.inputPath)) {
				throw new Error(
					`Your layouts have a circular reference, starting at ${this.key}! The layout at ${layout.inputPath} was specified twice in this layout chain.`,
				);
			}
			seen.add(layout.inputPath);
			layouts.push(layout);
			const { data } = await (layout.#source ??= layout.read());
			frontMatter.push(data);
			layout = data[key] ? TemplateLayout.getTemplate(data[key], this.extensionMap) : null;
		}
		const data = Merge({}, ...frontMatter.reverse());
		delete data[key];
		return { layouts, data };
	}

	async getData() {
		return (await (this.#chain ??= this.#resolve())).data;
	}

	async renderLayoutPageEntry(pageEntry) {
		const { layouts } = await (this.#chain ??= this.#resolve());
		let content = pageEntry.templateContent;
		for (const layout of layouts) {
			const { content: source } = await layout.#source;
			const render = await (layout.#compiled ??= layout.compile(source));
			const cdata = new CdataWrapper(pageEntry.page.templateSyntax, layout.templateRender.getEnginesList());
			content = cdata.unwrap(await render({ ...pageEntry.data, content: cdata.wrap(content) }));
		}
		// Collection items keep the unwrapped body.
		return content;
	}
}

export default TemplateLayout;
