import { statSync } from "node:fs";
import path from "node:path";
import { TemplatePath } from "@11ty/eleventy-utils";
import { isDynamicPattern } from "./GlobMatcher.js";

const relative = (file) => path.isAbsolute(file) ? path.relative(".", file) : file;
const directory = (dir) => {
	const normalized = TemplatePath.standardizeFilePath(dir);
	return normalized.endsWith("/") ? normalized : `${normalized}/`;
};

export default class ProjectDirectories {
	input = "./";
	inputFile;
	inputGlob;
	output = "./_site/";

	constructor({ input, inputDir, output }) {
		if (input) this.#setInput(input, inputDir);
		if (output !== undefined) this.output = directory(relative(output));
		this.#setSubdirectories({});
	}

	#setInput(input, inputDir) {
		const file = relative(input) || ".";
		const stat = statSync(file, { throwIfNoEntry: false });
		if (stat?.isDirectory()) {
			this.input = directory(file);
			return;
		}
		if (stat) {
			this.inputFile = TemplatePath.standardizeFilePath(file);
		} else if (isDynamicPattern(file)) {
			this.inputGlob = file;
		} else {
			throw new Error(`The input path "${input}" must exist or be a glob.`);
		}
		if (inputDir && !statSync(inputDir, { throwIfNoEntry: false })?.isDirectory()) {
			throw new Error(`Input directory "${inputDir}" must exist.`);
		}
		this.input = directory(inputDir ? relative(inputDir) : TemplatePath.getDirFromFilePath(file));
	}

	#setSubdirectories({ data = "_data", includes = "_includes", layouts }) {
		// These paths are input-relative. An empty string means the input itself;
		// omitting layouts makes layout lookup use the includes directory.
		const child = (dir) => directory(TemplatePath.join(this.input, dir || ""));
		this.data = child(data);
		this.includes = child(includes);
		this.layouts = layouts === undefined ? undefined : child(layouts);
	}

	apply(dir) {
		if (dir.input && directory(relative(dir.input)) !== this.input) this.#setInput(dir.input);
		if (dir.output !== undefined) this.output = directory(relative(dir.output));
		this.#setSubdirectories(dir);
	}

	isTemplateFile(filePath) {
		if (!filePath.startsWith(this.input)) return false;
		for (const dir of [this.layouts, this.includes, this.data]) {
			if (dir && dir !== this.input && filePath.startsWith(dir)) return false;
		}
		return true;
	}

	getLayoutPath(file) {
		return TemplatePath.addLeadingDotSlash(
			TemplatePath.join(this.layouts || this.includes, TemplatePath.standardizeFilePath(file)),
		);
	}
}
