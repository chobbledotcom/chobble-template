import { readFileSync } from "node:fs";
import { extname } from "node:path";
import { renderMarkdown } from "./Engines/Markdown.js";
import { parseFrontMatter } from "./FrontMatter.js";
import { createDebug } from "./Util/DebugLogUtil.js";
import TemplateData from "./Data/TemplateData.js";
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

	constructor(inputPath, renderers) {
		this.inputPath = inputPath;
		this.renderers = renderers;
		this.config = renderers.config;
		this.extension = extname(inputPath).slice(1).toLowerCase();
		this.syntax = this.extension === "md" ? "liquid,md" : "liquid";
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
			const { liquid } = this.renderers;
			if (!bypassMarkdown) {
				if (!this.#body) {
					const render = liquid.compile(str, this.inputPath);
					this.#body = this.extension === "md" ? async (data) => renderMarkdown(await render(data)) : render;
				}
				return this.#body;
			}
			// Permalinks and computed strings skip Markdown, even when they
			// happen to contain the exact same text as the page body.
			const expressions = this.#expressions ??= new Map();
			if (!expressions.has(str)) expressions.set(str, liquid.compile(str, this.inputPath));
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
		return typeof permalink === "string" ? this.render(permalink, data, true) : permalink;
	}

	async render(str, data, bypassMarkdown = false) {
		try {
			if (bypassMarkdown && !this.renderers.liquid.needsCompilation(str)) return str;
			return await this.compile(str, bypassMarkdown)(data);
		} catch (error) {
			const engine = this.syntax;
			debug(`Having trouble rendering ${engine} template ${this.inputPath}: %O`, str);
			throw new TemplateContentRenderError(
				`Having trouble rendering ${engine} template ${this.inputPath}`,
				error,
			);
		}
	}
}

export default TemplateContent;
