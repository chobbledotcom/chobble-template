import Liquid from "./Engines/Liquid.js";

// Shorthand layouts prefer HTML when multiple extensions share a name.
export const BUILTIN_EXTENSIONS = Object.freeze(["html", "liquid", "md"]);

// Layout and Liquid caches live for one build.
export default class ExtensionMap {
	#liquid;
	layouts = new Map();

	constructor(config) {
		this.config = config;
		this.compilers = config.fileCompilers;
		this.extensions = [...BUILTIN_EXTENSIONS, ...this.compilers.keys()];
	}

	get liquid() {
		return (this.#liquid ??= new Liquid(this.config));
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
