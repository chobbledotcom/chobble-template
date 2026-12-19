import BaseError from "./Errors/BaseError.js";

class TemplateRenderUnknownEngineError extends BaseError {}

// File input uses Liquid before Markdown. An explicit `renderContent: "md"`
// renders authored text as Markdown only, without evaluating embedded Liquid.
export default class TemplateRender {
	constructor(inputPath, extensionMap) {
		this.inputPath = inputPath;
		this.extensionMap = extensionMap;
		this.extension = extensionMap.getKey(inputPath);
		this.compiler = extensionMap.compilers.get(this.extension);
		this.outputFileExtension = this.compiler?.outputFileExtension ?? "html";
		this.useLayouts = this.compiler?.useLayouts ?? true;
	}

	getEnginesList(override) {
		if (override === undefined) {
			if (this.compiler) return this.extension;
			if (this.extension === "md") return "liquid,md";
			if (this.extension === "html" || this.extension === "liquid") return "liquid";
			throw new TemplateRenderUnknownEngineError(`Unknown template extension: ${this.inputPath}`);
		}

		if (override === false || override === "") return "html";
		if (override === "md" || override === "liquid" || override === "html") return override;
		if (typeof override !== "string") {
			throw new TypeError(`Expected a template syntax string for ${this.inputPath}`);
		}
		const names = override.toLowerCase().split(",").map((name) => name.trim());
		for (const name of names) {
			if (name !== "md" && name !== "liquid" && name !== "html") {
				throw new TemplateRenderUnknownEngineError(`Unknown template syntax: ${name}`);
			}
		}
		if (names.includes("md")) return names.includes("liquid") ? "liquid,md" : "md";
		return names.includes("liquid") ? "liquid" : "html";
	}

	getReadableEnginesListDifferingFromFileExtension() {
		if (this.extension === "md" || this.extension === "html") return "liquid";
	}

	async compile(source, syntax, bypassMarkdown = false) {
		if (this.compiler && syntax === this.extension) {
			return this.compiler.compile(source, this.inputPath);
		}

		const liquid = syntax === "liquid" || syntax === "liquid,md";
		const markdown = !bypassMarkdown && (syntax === "md" || syntax === "liquid,md");
		const render = liquid ? await this.extensionMap.liquid.compile(source, this.inputPath) : null;
		if (!markdown) return render ?? (() => source);

		const md = this.extensionMap.markdown;
		return render
			? async (data) => md.render(await render(data), data)
			: (data) => md.render(source, data);
	}
}
