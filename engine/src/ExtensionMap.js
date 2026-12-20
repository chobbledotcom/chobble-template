import { TemplatePath } from "@11ty/eleventy-utils";
import markdownIt from "markdown-it";
import Liquid from "./Engines/Liquid.js";

export const BUILTIN_EXTENSIONS = Object.freeze(["liquid", "md", "html"]);

// One instance per build. Layout lookup and file discovery share the same order.
export default class ExtensionMap {
	#liquid;
	#markdown;
	layouts = new Map();

	constructor(templateConfig) {
		this.templateConfig = templateConfig;
		this.config = templateConfig.getConfig();
		this.compilers = this.config.fileCompilers;
		this.extensions = [...BUILTIN_EXTENSIONS, ...this.compilers.keys()];
	}

	get liquid() {
		return (this.#liquid ??= new Liquid(this.templateConfig));
	}

	get markdown() {
		if (!this.#markdown) {
			const md = markdownIt({ html: true }).disable("code");
			for (const amend of this.config.libraryAmendments.md || []) {
				amend(md);
			}
			this.#markdown = md;
		}
		return this.#markdown;
	}

	getFileList(path) {
		return this.extensions.map((extension) => `${path}.${extension}`);
	}

	getGlobs(inputDir) {
		const dir = TemplatePath.convertToRecursiveGlobSync(inputDir);
		return [`${dir}/*.{${this.extensions.join(",")}}`];
	}

	getKey(path) {
		const extension = path.slice(path.lastIndexOf(".") + 1).toLowerCase();
		if (this.extensions.includes(extension)) {
			return extension;
		}
	}

	hasEngine(path) {
		return this.getKey(path) !== undefined;
	}

	removeTemplateExtension(path) {
		const extension = this.getKey(path);
		return extension ? path.slice(0, -extension.length - 1) : path;
	}
}
