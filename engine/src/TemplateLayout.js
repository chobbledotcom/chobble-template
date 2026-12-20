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
	#dataCache;

	constructor(key, extensionMap) {
		super(resolveLayout(key, extensionMap), extensionMap.templateConfig);
		this.extensionMap = extensionMap;
		this.dataKeyLayoutPath = key;
	}

	static getTemplate(key, extensionMap) {
		if (!extensionMap.config.useTemplateCache) return new TemplateLayout(key, extensionMap);
		const { layouts } = extensionMap;
		if (!layouts.has(key)) layouts.set(key, new TemplateLayout(key, extensionMap));
		return layouts.get(key);
	}

	async getTemplateLayoutMapEntry() {
		const { data: frontMatterData } = await this.read();
		return {
			// Used by `TemplateLayout.getTemplate()`
			key: this.dataKeyLayoutPath,

			inputPath: this.inputPath,

			// used by `this.getData()`
			frontMatterData,
		};
	}

	async #getTemplateLayoutMap() {
		// Track resolved paths so aliases cannot conceal a circular layout chain.
		let layoutChain = new Set();
		layoutChain.add(this.inputPath);

		let cfgKey = this.config.keys.layout;
		let map = [];
		let mapEntry = await this.getTemplateLayoutMapEntry();

		map.push(mapEntry);

		while (mapEntry.frontMatterData && cfgKey in mapEntry.frontMatterData) {
			// Layout of the current layout
			let parentLayoutKey = mapEntry.frontMatterData[cfgKey];

			const layout = TemplateLayout.getTemplate(parentLayoutKey, this.extensionMap);

			// Abort if a circular layout chain is detected. Otherwise, we'll time out and run out of memory.
			if (layoutChain.has(layout.inputPath)) {
				throw new Error(
					`Your layouts have a circular reference, starting at ${map[0].key}! The layout at ${layout.inputPath} was specified twice in this layout chain.`,
				);
			}

			// Keep track of this layout so we can detect duplicates in subsequent iterations
			layoutChain.add(layout.inputPath);

			// reassign for next loop
			mapEntry = await layout.getTemplateLayoutMapEntry();

			map.push(mapEntry);
		}

		this.layoutChain = Array.from(layoutChain);

		return map;
	}

	async getTemplateLayoutMap() {
		if (!this.cachedLayoutMap) {
			this.cachedLayoutMap = this.#getTemplateLayoutMap();
		}

		return this.cachedLayoutMap;
	}

	async getLayoutChain() {
		if (!Array.isArray(this.layoutChain)) {
			await this.getTemplateLayoutMap();
		}

		return this.layoutChain;
	}

	async #getData() {
		let map = await this.getTemplateLayoutMap();
		let dataToMerge = [];
		for (let j = map.length - 1; j >= 0; j--) {
			dataToMerge.push(map[j].frontMatterData);
		}

		// Deep merge of layout front matter
		let data = Merge({}, ...dataToMerge);
		delete data[this.config.keys.layout];

		return data;
	}

	async getData() {
		if (!this.#dataCache) {
			this.#dataCache = this.#getData();
		}

		return this.#dataCache;
	}

	async #getCachedCompiledLayoutFunction() {
		let rawInput = await this.getPreRender();
		return this.compile(rawInput);
	}

	// Do only cache this layout’s render function and delegate the rest to the other templates.
	async getCachedCompiledLayoutFunction() {
		if (!this.cachedCompiledLayoutFunction) {
			this.cachedCompiledLayoutFunction = this.#getCachedCompiledLayoutFunction();
		}

		return this.cachedCompiledLayoutFunction;
	}

	async getCompiledLayoutFunctions() {
		const [, parent] = await this.getTemplateLayoutMap();
		const render = await this.getCachedCompiledLayoutFunction();
		const functions = [{ template: this, render }];
		if (parent) {
			const layout = TemplateLayout.getTemplate(parent.key, this.extensionMap);
			functions.push(...await layout.getCompiledLayoutFunctions());
		}
		return functions;
	}

	async render() {
		throw new Error("Internal error: `render` was removed from TemplateLayout.js in Eleventy 3.0.");
	}

	// Inefficient? We want to compile all the templatelayouts into a single reusable callback?
	// Trouble: layouts may need data variables present downstream/upstream
	// This is called from Template->renderPageEntry
	async renderLayoutPageEntry(pageEntry) {
		let pageTemplateSyntax = pageEntry.template?.getEngineNames(
			pageEntry.data[this.config.keys.engineOverride],
		);
		let templateContent = pageEntry.templateContent;
		let compiledFunctions = await this.getCompiledLayoutFunctions();

		for (let { render, template } of compiledFunctions) {
			let layoutTemplateSyntax = template.getEngineNames(); // templateEngineOverride not supported in layouts
			let cdata = new CdataWrapper(pageTemplateSyntax, layoutTemplateSyntax);

			let data = {
				...pageEntry.data,
				// This should come *after* data, so `content` have override `content` props set in data cascade
				content: cdata.wrap(templateContent),
			};
			templateContent = cdata.unwrap(await render(data));
		}

		// Don’t set `templateContent` on pageEntry because collection items should not have layout markup
		return templateContent;
	}
}

export default TemplateLayout;
