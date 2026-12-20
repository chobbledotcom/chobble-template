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
	#file;

	constructor(inputPath, extensionMap) {
		this.inputPath = inputPath;
		this.extensionMap = extensionMap;
		this.config = extensionMap.config;
		this.templateRender = new TemplateRender(inputPath, extensionMap);
		if (this.config.useTemplateCache) {
			const { templateCache } = extensionMap.templateConfig;
			const path = TemplatePath.addLeadingDotSlash(inputPath);
			if (!templateCache.has(path)) templateCache.set(path, {});
			this.#file = templateCache.get(path);
		}
	}

	async read() {
		const source = this.#file?.source ?? readFileSync(this.inputPath, "utf8");
		if (this.#file) this.#file.source = source;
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

	async compile(str, bypassMarkdown = false, engineOverride) {
		const renderer = this.templateRender;
		const syntax = renderer.getEnginesList(engineOverride);
		let cache;
		let key;
		if (this.#file) {
			cache = this.#file.compiled ??= new Map();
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

	async renderPermalink(permalink, data) {
		if (typeof permalink === "function") {
			const result = await permalink.call({ ...this.config.javascriptFunctions }, data);
			return Buffer.isBuffer(result) ? result.toString() : result;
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
}

export default TemplateContent;
