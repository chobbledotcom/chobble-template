import { readFileSync } from "node:fs";
import matter from "@11ty/gray-matter";
import lodash from "@11ty/lodash-custom";
import { DeepCopy, TemplatePath } from "@11ty/eleventy-utils";

import JavaScriptFrontMatter from "./Engines/FrontMatter/JavaScript.js";
import { createDebug } from "./Util/DebugLogUtil.js";
import { EOL } from "./Util/NewLineAdapter.js";
import TemplateData from "./Data/TemplateData.js";
import TemplateRender from "./TemplateRender.js";
import BaseError from "./Errors/BaseError.js";
import ErrorUtil from "./Errors/ErrorUtil.js";
import eventBus from "./EventBus.js";

const { set: lodashSet } = lodash;
const debug = createDebug("TemplateContent");

class TemplateContentFrontMatterError extends BaseError {}
class TemplateContentCompileError extends BaseError {}
class TemplateContentRenderError extends BaseError {}

class TemplateContent {
	#config;
	#templateRender;
	#extensionMap;
	#configOptions;
	#frontMatterOptions;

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
			delete this.inputContent;
			delete this._frontMatterDataCache;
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

	get bench() {
		return this.config.benchmarkManager.get("Aggregate");
	}

	get templateRender() {
		return (this.#templateRender ??= new TemplateRender(this.inputPath, this.extensionMap));
	}

	// For monkey patchers
	get frontMatter() {
		if (this.frontMatterOverride) {
			return this.frontMatterOverride;
		} else {
			throw new Error(
				"Unfortunately you’re using code that monkey patched some Eleventy internals and it isn’t async-friendly. Change your code to use the async `read()` method on the template instead!",
			);
		}
	}

	// For monkey patchers
	set frontMatter(contentOverride) {
		this.frontMatterOverride = contentOverride;
	}

	getInputPath() {
		return this.inputPath;
	}

	getInputDir() {
		return this.inputDir;
	}

	getFrontMatterParsingOptions() {
		if (!this.#frontMatterOptions) {
			this.#frontMatterOptions = DeepCopy(
				{
					// Set a project-wide default.
					// language: "yaml",

					// Supplementary engines
					engines: {
						// Moved to a fork of gray-matter to modernize to js-yaml@4 internally
						// yaml: yaml.load.bind(yaml),

						// Backwards compatible with `js` object front matter
						// https://github.com/11ty/eleventy/issues/2819
						javascript: JavaScriptFrontMatter,

						// Upstream `js` was removed in @11ty/gray-matter@2
						js: JavaScriptFrontMatter,

						node: function () {
							throw new Error(
								"The `node` front matter type was a 3.0.0-alpha.x only feature, removed for stable release. Rename to `js` or `javascript` instead!",
							);
						},
					},
				},
				this.config.frontMatterParsingOptions,
			);
		}

		return this.#frontMatterOptions;
	}

	async #read() {
		let content = await this.inputContent;

		if (content || content === "") {
			let options = this.getFrontMatterParsingOptions();
			let fm;
			try {
				// Added in 3.0, passed along to front matter engines
				options.filePath = this.inputPath;
				fm = matter(content, options);
			} catch (e) {
				throw new TemplateContentFrontMatterError(
					`Having trouble reading front matter from template ${this.inputPath}`,
					e,
				);
			}

			if (typeof fm.data?.then === "function") {
				fm.data = await fm.data;
			}

			if (options.excerpt && fm.excerpt) {
				let excerptString = fm.excerpt + (options.excerpt_separator || "---");
				if (fm.content.startsWith(excerptString + EOL)) {
					// with an os-specific newline after excerpt separator
					fm.content = fm.excerpt.trim() + "\n" + fm.content.slice((excerptString + EOL).length);
				} else if (fm.content.startsWith(excerptString + "\n")) {
					// with a newline (\n) after excerpt separator
					// This is necessary for some git configurations on windows
					fm.content = fm.excerpt.trim() + "\n" + fm.content.slice((excerptString + 1).length);
				} else if (fm.content.startsWith(excerptString)) {
					// no newline after excerpt separator
					fm.content = fm.excerpt + fm.content.slice(excerptString.length);
				}

				// alias, defaults to page.excerpt
				let alias = options.excerpt_alias || "page.excerpt";
				lodashSet(fm.data, alias, fm.excerpt);
			}

			// For monkey patchers that used `frontMatter` 🤧
			// https://github.com/11ty/eleventy/issues/613#issuecomment-999637109
			// https://github.com/11ty/eleventy/issues/2710#issuecomment-1373854834
			// Removed this._frontMatter monkey patcher help in 3.0.0-alpha.7

			return fm;
		} else {
			return {
				data: {},
				content: "",
				excerpt: "",
			};
		}
	}

	async read() {
		if (!this.readingPromise) {
			if (!this.inputContent) {
				// @cachedproperty
				this.inputContent = this.getInputContent();
			}

			// @cachedproperty
			this.readingPromise = this.#read();
		}

		return this.readingPromise;
	}

	/* Incremental builds cache the Template instances (in TemplateWriter) but
	 * these template specific caches are important for Pagination */
	static cache(path, content) {
		this._inputCache.set(TemplatePath.absolutePath(path), content);
	}

	static getCached(path) {
		return this._inputCache.get(TemplatePath.absolutePath(path));
	}

	static deleteFromInputCache(path) {
		this._inputCache.delete(TemplatePath.absolutePath(path));
	}

	// Used via clone
	setInputContent(content) {
		this.inputContent = content;
	}

	getInputContent() {
		let templateBenchmark = this.bench.get("Template Read");
		templateBenchmark.before();

		let content;

		if (this.config.useTemplateCache) {
			content = TemplateContent.getCached(this.inputPath);
		}

		if (!content && content !== "") {
			content = readFileSync(this.inputPath, "utf8");

			if (this.config.useTemplateCache) {
				TemplateContent.cache(this.inputPath, content);
			}
		}

		templateBenchmark.after();

		return content;
	}

	async _testGetFrontMatter() {
		let fm = this.frontMatterOverride ? this.frontMatterOverride : await this.read();

		return fm;
	}

	async getPreRender() {
		let fm = this.frontMatterOverride ? this.frontMatterOverride : await this.read();

		return fm.content;
	}

	async #getFrontMatterData() {
		let fm = await this.read();

		// gray-matter isn’t async-friendly but can return a promise from custom front matter
		if (fm.data instanceof Promise) {
			fm.data = await fm.data;
		}

		let frontMatterData = Object.assign({}, fm.data);

		TemplateData.cleanupData(frontMatterData, { file: this.inputPath });

		return {
			data: frontMatterData,
			excerpt: fm.excerpt,
		};
	}

	async getFrontMatterData() {
		if (!this._frontMatterDataCache) {
			// @cachedproperty
			this._frontMatterDataCache = this.#getFrontMatterData();
		}

		return this._frontMatterDataCache;
	}

	getEngineNames(engineOverride) {
		return this.templateRender.getEnginesList(engineOverride);
	}

	async compile(str, { type, bypassMarkdown = false, engineOverride } = {}) {
		const renderer = this.templateRender;
		const syntax = renderer.getEnginesList(engineOverride);
		let cache;
		let key;
		if (this.config.useTemplateCache) {
			cache = TemplateContent._compileCache.get(this.inputPath);
			if (!cache) {
				cache = new Map();
				TemplateContent._compileCache.set(this.inputPath, cache);
			}
			// The same text may be a page body, a permalink or a computed value.
			key = `${this.eleventyConfig.userConfig._getUniqueId()}:${syntax}:${bypassMarkdown}:${str}`;
			if (cache.has(key)) {
				this.bench.get("(count) Template Compile Cache Hit").incrementCount();
				return cache.get(key);
			}
			this.bench.get("(count) Template Compile Cache Miss").incrementCount();
		}

		const typeStr = type ? ` ${type}` : "";
		const templateBenchmark = this.bench.get(`Template Compile${typeStr}`);
		const inputPathBenchmark = this.bench.get(`> Compile${typeStr} > ${this.inputPath}`);
		templateBenchmark.before();
		inputPathBenchmark.before();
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
		} finally {
			inputPathBenchmark.after();
			templateBenchmark.after();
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

		return this._render(str, data, {
			type: "Computed Data",
			bypassMarkdown: true,
		});
	}

	async renderPermalink(permalink, data) {
		if (typeof permalink === "function") {
			return this._renderFunction(permalink, data);
		}
		if (this.templateRender.compiler || typeof permalink !== "string") {
			return permalink;
		}
		return this._render(permalink, data, {
			type: "Permalink",
			bypassMarkdown: true,
		});
	}

	async render(str, data, bypassMarkdown) {
		return this._render(str, data, {
			type: "Content",
			bypassMarkdown,
		});
	}

	_getPaginationLogSuffix(data) {
		let suffix = [];
		if ("pagination" in data) {
			suffix.push(" (");
			if (data.pagination.pages) {
				suffix.push(
					`${data.pagination.pages.length} page${data.pagination.pages.length !== 1 ? "s" : ""}`,
				);
			} else {
				suffix.push("Pagination");
			}
			suffix.push(")");
		}
		return suffix.join("");
	}

	async _render(str, data, options = {}) {
		let { bypassMarkdown, type } = options;

		try {
			if (bypassMarkdown && !this.extensionMap.liquid.needsCompilation(str)) {
				return str;
			}

			let fn = await this.compile(str, {
				bypassMarkdown,
				engineOverride: data[this.config.keys.engineOverride],
				type,
			});

			if (fn === undefined) {
				return;
			} else if (typeof fn !== "function") {
				throw new Error(`The \`compile\` function did not return a function. Received ${fn}`);
			}

			// Benchmark
			let templateBenchmark = this.bench.get("Render");
			let inputPathBenchmark = this.bench.get(
				`> Render${type ? ` ${type}` : ""} > ${this.inputPath}${this._getPaginationLogSuffix(data)}`,
			);

			templateBenchmark.before();
			if (inputPathBenchmark) {
				inputPathBenchmark.before();
			}

			let rendered = await fn(data);

			if (inputPathBenchmark) {
				inputPathBenchmark.after();
			}
			templateBenchmark.after();

			return rendered;
		} catch (e) {
			if (ErrorUtil.isPrematureTemplateContentError(e)) {
				return Promise.reject(e);
			} else {
				const engine = this.templateRender.getEnginesList();
				debug(`Having trouble rendering ${engine} template ${this.inputPath}: %O`, str);
				return Promise.reject(
					new TemplateContentRenderError(
						`Having trouble rendering ${engine} template ${this.inputPath}`,
						e,
					),
				);
			}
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

TemplateContent._inputCache = new Map();
TemplateContent._compileCache = new Map();
eventBus.on("buildawesome.resourcemodified", (path) => {
	// delete from input cache
	TemplateContent.deleteFromInputCache(path);

	// delete from compile cache
	let normalized = TemplatePath.addLeadingDotSlash(path);
	let compileCache = TemplateContent._compileCache.get(normalized);
	if (compileCache) {
		compileCache.clear();
	}
});

// Used when the configuration file reset https://github.com/11ty/eleventy/issues/2147
eventBus.on("buildawesome.compilecachereset", () => {
	TemplateContent._compileCache = new Map();
});

export default TemplateContent;
