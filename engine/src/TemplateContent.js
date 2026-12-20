import { readFileSync } from "node:fs";
import matter from "@11ty/gray-matter";
import { TemplatePath } from "@11ty/eleventy-utils";

import JavaScriptFrontMatter from "./Engines/FrontMatter/JavaScript.js";
import { createDebug } from "./Util/DebugLogUtil.js";
import TemplateData from "./Data/TemplateData.js";
import TemplateRender from "./TemplateRender.js";
import BaseError from "./Errors/BaseError.js";
import ErrorUtil from "./Errors/ErrorUtil.js";

const debug = createDebug("TemplateContent");

class TemplateContentFrontMatterError extends BaseError {}
class TemplateContentCompileError extends BaseError {}
class TemplateContentRenderError extends BaseError {}

class TemplateContent {
	#config;
	#templateRender;
	#extensionMap;
	#configOptions;

	constructor(inputPath, templateConfig) {
		if (!templateConfig || templateConfig.constructor.name !== "TemplateConfig") {
			throw new Error("Missing or invalid `templateConfig` argument");
		}
		this.eleventyConfig = templateConfig;
		this.inputPath = inputPath;
	}

	resetCachedTemplate({ eleventyConfig }) {
		this.eleventyConfig = eleventyConfig;
	}

	get dirs() {
		return this.eleventyConfig.directories;
	}

	get inputDir() {
		return this.dirs.input;
	}

	get outputDir() {
		return this.dirs.output;
	}

	getResetTypes(types) {
		if (types) {
			return Object.assign(
				{
					data: false,
					read: false,
					render: false,
				},
				types,
			);
		}

		return {
			data: true,
			read: true,
			render: true,
		};
	}

	// Called during an incremental build when the template instance is cached but needs to be reset because it has changed
	resetCaches(types) {
		types = this.getResetTypes(types);

		if (types.read) {
			delete this.readingPromise;
		}
		if (types.render) {
			this.#templateRender = undefined;
		}
	}

	get extensionMap() {
		if (!this.#extensionMap) {
			throw new Error("Internal error: Missing `extensionMap` in TemplateContent.");
		}
		return this.#extensionMap;
	}

	set extensionMap(map) {
		this.#extensionMap = map;
		this.#templateRender = undefined;
	}

	set eleventyConfig(config) {
		this.#config = config;

		if (this.#config.constructor.name === "TemplateConfig") {
			this.#configOptions = this.#config.getConfig();
		} else {
			throw new Error("Tried to get an TemplateConfig but none was found.");
		}
	}

	get eleventyConfig() {
		if (this.#config.constructor.name === "TemplateConfig") {
			return this.#config;
		}
		throw new Error("Tried to get an TemplateConfig but none was found.");
	}

	get config() {
		if (this.#config.constructor.name === "TemplateConfig" && !this.#configOptions) {
			this.#configOptions = this.#config.getConfig();
		}

		return this.#configOptions;
	}

	get templateRender() {
		return (this.#templateRender ??= new TemplateRender(this.inputPath, this.extensionMap));
	}

	async #read() {
		const source = this.getInputContent();
		let parsed;
		try {
			parsed = matter(source, {
				filePath: this.inputPath,
				engines: { js: JavaScriptFrontMatter, javascript: JavaScriptFrontMatter },
			});
			// JavaScript front matter can import modules asynchronously.
			parsed.data = await parsed.data;
		} catch (error) {
			throw new TemplateContentFrontMatterError(
				`Having trouble reading front matter from template ${this.inputPath}`,
				error,
			);
		}
		return {
			content: parsed.content,
			data: TemplateData.cleanupData({ ...parsed.data }, { file: this.inputPath }),
		};
	}

	read() {
		this.readingPromise ??= this.#read();
		return this.readingPromise;
	}

	get fileCache() {
		if (!this.config.useTemplateCache) return;
		const { templateCache } = this.eleventyConfig;
		const path = TemplatePath.addLeadingDotSlash(this.inputPath);
		if (!templateCache.has(path)) templateCache.set(path, {});
		return templateCache.get(path);
	}

	getInputContent() {
		const cache = this.fileCache;
		if (!cache) return readFileSync(this.inputPath, "utf8");
		return (cache.source ??= readFileSync(this.inputPath, "utf8"));
	}

	async getPreRender() {
		return (await this.read()).content;
	}

	getEngineNames(engineOverride) {
		return this.templateRender.getEnginesList(engineOverride);
	}

	async compile(str, bypassMarkdown = false, engineOverride) {
		const renderer = this.templateRender;
		const syntax = renderer.getEnginesList(engineOverride);
		let cache;
		let key;
		const file = this.fileCache;
		if (file) {
			cache = file.compiled ??= new Map();
			// The same text may be a page body, a permalink or a computed value.
			key = `${syntax}:${bypassMarkdown}:${str}`;
			if (cache.has(key)) return cache.get(key);
		}

		try {
			const result = renderer.compile(str, syntax, bypassMarkdown);
			cache?.set(key, result);
			return await result;
		} catch (error) {
			cache?.delete(key);
			throw new TemplateContentCompileError(
				`Having trouble compiling template ${this.inputPath}`,
				error,
			);
		}
	}

	getParseForSymbolsFunction(str) {
		if (this.templateRender.compiler) return;
		return () => {
			const liquid = this.extensionMap.liquid;
			if (Array.isArray(str)) {
				return str.flatMap((entry) => typeof entry === "string" ? liquid.parseForSymbols(entry) : []);
			}
			return typeof str === "string" ? liquid.parseForSymbols(str) : [];
		};
	}

	// used by computed data or for permalink functions
	async _renderFunction(fn, ...args) {
		let mixins = Object.assign({}, this.config.javascriptFunctions);
		let result = await fn.call(mixins, ...args);

		// normalize Buffer away if returned from permalink
		if (Buffer.isBuffer(result)) {
			return result.toString();
		}

		return result;
	}

	async renderComputedData(str, data) {
		if (typeof str === "function") {
			return this._renderFunction(str, data);
		}

		return this.render(str, data, true);
	}

	async renderPermalink(permalink, data) {
		if (typeof permalink === "function") {
			return this._renderFunction(permalink, data);
		}
		if (this.templateRender.compiler || typeof permalink !== "string" || !permalink.includes("{")) {
			return permalink;
		}
		return this.render(permalink, data, true);
	}

	async render(str, data, bypassMarkdown = false) {
		try {
			if (bypassMarkdown && !this.extensionMap.liquid.needsCompilation(str)) {
				return str;
			}

			const fn = await this.compile(str, bypassMarkdown, data[this.config.keys.engineOverride]);
			if (fn === undefined) return;
			if (typeof fn !== "function") {
				throw new Error(`The \`compile\` function did not return a function. Received ${fn}`);
			}

			return await fn(data);
		} catch (error) {
			if (ErrorUtil.isPrematureTemplateContentError(error)) throw error;
			const engine = this.templateRender.getEnginesList();
			debug(`Having trouble rendering ${engine} template ${this.inputPath}: %O`, str);
			throw new TemplateContentRenderError(
				`Having trouble rendering ${engine} template ${this.inputPath}`,
				error,
			);
		}
	}

	isFileRelevantToThisTemplate(incrementalFile, { isFullTemplate } = {}) {
		if (!incrementalFile) return true;
		const { uses } = this.config;
		if (uses.isFileRelevantTo(this.inputPath, incrementalFile)) return true;

		// A partial can change the output of another file compiled by the same compiler.
		const { compiler, extension } = this.templateRender;
		if (compiler && incrementalFile.endsWith(`.${extension}`)) return true;

		// Includes and other untracked inputs require a full rebuild.
		return !isFullTemplate && uses.getDependencies(incrementalFile) === false;
	}
}

export default TemplateContent;
