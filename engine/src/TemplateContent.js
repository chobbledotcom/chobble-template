import { readFileSync } from "node:fs";
import { parseFrontMatter } from "./FrontMatter.js";
import { createDebug } from "./Util/DebugLogUtil.js";
import TemplateData from "./Data/TemplateData.js";
import TemplateRender from "./TemplateRender.js";
import { BuildError } from "./Errors.js";

const debug = createDebug("TemplateContent");

class TemplateContentFrontMatterError extends BuildError {}
class TemplateContentCompileError extends BuildError {}
class TemplateContentRenderError extends BuildError {}

class TemplateContent {
	// Renderers capture Liquid's include cache. Share them between pages of a
	// paginated template, never across builds.
	#body;
	#expressions;

	constructor(inputPath, extensionMap) {
		this.inputPath = inputPath;
		this.extensionMap = extensionMap;
		this.config = extensionMap.config;
		this.templateRender = new TemplateRender(inputPath, extensionMap);
	}

	read() {
		const { templateCache } = this.config;
		if (!templateCache.has(this.inputPath)) {
			templateCache.set(this.inputPath, readFileSync(this.inputPath, "utf8"));
		}
		const source = templateCache.get(this.inputPath);
		try {
			const { content, data } = parseFrontMatter(source);
			return { content, data: TemplateData.cleanupData(data, this.inputPath) };
		} catch (error) {
			throw new TemplateContentFrontMatterError(
				`Having trouble reading front matter from template ${this.inputPath}`,
				error,
			);
		}
	}

	compile(str, bypassMarkdown = false) {
		try {
			if (!bypassMarkdown) return this.#body ??= this.templateRender.compile(str, false);
			// Permalinks and computed strings skip Markdown, even when they
			// happen to contain the exact same text as the page body.
			const expressions = this.#expressions ??= new Map();
			if (!expressions.has(str)) expressions.set(str, this.templateRender.compile(str, true));
			return expressions.get(str);
		} catch (error) {
			throw new TemplateContentCompileError(
				`Having trouble compiling template ${this.inputPath}`,
				error,
			);
		}
	}

	async renderPermalink(permalink, data) {
		if (typeof permalink === "function") {
			const result = await permalink(data);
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

			const fn = this.compile(str, bypassMarkdown);
			if (fn === undefined) return;
			if (typeof fn !== "function") {
				throw new Error(`The \`compile\` function did not return a function. Received ${fn}`);
			}

			return await fn(data);
		} catch (error) {
			const engine = this.templateRender.syntax;
			debug(`Having trouble rendering ${engine} template ${this.inputPath}: %O`, str);
			throw new TemplateContentRenderError(
				`Having trouble rendering ${engine} template ${this.inputPath}`,
				error,
			);
		}
	}
}

export default TemplateContent;
