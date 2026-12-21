import { BuildError } from "./Errors.js";
import { renderMarkdown } from "./Engines/Markdown.js";

class TemplateRenderUnknownEngineError extends BuildError {}

export default class TemplateRender {
	constructor(inputPath, extensionMap) {
		this.inputPath = inputPath;
		this.extensionMap = extensionMap;
		this.extension = extensionMap.getKey(inputPath);
		if (!this.extension) throw new TemplateRenderUnknownEngineError(`Unknown template extension: ${inputPath}`);
		this.compiler = extensionMap.compilers.get(this.extension);
		this.outputFileExtension = this.compiler?.outputFileExtension ?? "html";
		this.useLayouts = this.compiler?.useLayouts ?? true;
		this.syntax = this.compiler ? this.extension : this.extension === "md" ? "liquid,md" : "liquid";
	}

	compile(source, bypassMarkdown) {
		if (this.compiler) return this.compiler.compile(source, this.inputPath);
		const render = this.extensionMap.liquid.compile(source, this.inputPath);
		if (this.extension !== "md" || bypassMarkdown) return render;
		return async (data) => renderMarkdown(await render(data));
	}
}
