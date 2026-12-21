import { readFileSync } from "node:fs";
import { parseTemplate } from "./FrontMatter.js";
import { createDebug } from "./Util/DebugLogUtil.js";
import TemplateData from "./Data/TemplateData.js";
import TemplateRender from "./TemplateRender.js";
import { BuildError } from "./Errors.js";

const debug = createDebug("TemplateContent");

class TemplateContentFrontMatterError extends BuildError {}
class TemplateContentCompileError extends BuildError {}
class TemplateContentRenderError extends BuildError {}

class TemplateContent {
	#file;

	constructor(inputPath, extensionMap) {
		this.inputPath = inputPath;
		this.extensionMap = extensionMap;
		this.config = extensionMap.config;
		this.templateRender = new TemplateRender(inputPath, extensionMap);
		if (this.config.useTemplateCache) {
			const { templateCache } = this.config;
			if (!templateCache.has(inputPath)) templateCache.set(inputPath, {});
			this.#file = templateCache.get(inputPath);
		}
	}

	async read() {
		const source = this.#file?.source ?? readFileSync(this.inputPath, "utf8");
		if (this.#file) this.#file.source = source;
		try {
			const { content, data } = await parseTemplate(source, this.inputPath);
			return { content, data: TemplateData.cleanupData(data, { file: this.inputPath }) };
		} catch (error) {
			throw new TemplateContentFrontMatterError(
				`Having trouble reading front matter from template ${this.inputPath}`,
				error,
			);
		}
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
