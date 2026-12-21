import { existsSync, readFileSync } from "node:fs";
import { posix as path } from "node:path";
import { LOCAL_DATA_SUFFIX } from "./Data/TemplateData.js";
import { isTemplate, TEMPLATE_EXTENSIONS } from "./TemplateFileSlug.js";
import TemplatePassthrough from "./TemplatePassthrough.js";
import { dirContains } from "./Util/PathNormalizer.js";
import { findFiles } from "./Util/GlobMatcher.js";

function readIgnores(file, patterns) {
	if (!existsSync(file)) return;
	const dir = path.dirname(file);
	for (const raw of readFileSync(file, "utf8").split("\n")) {
		const line = raw.trim();
		// Ignore files are exclusion-only; negation has never been supported.
		if (!line || line.startsWith("#") || line.startsWith("!")) continue;
		// In .gitignore a trailing slash restricts the kind, not the depth.
		// A leading or interior slash anchors the pattern to the ignore file.
		const directory = line.endsWith("/");
		const name = directory ? line.slice(0, -1) : line;
		const anywhere = file === "./.gitignore" && !name.includes("/");
		patterns.add(path.join(dir, anywhere ? "**" : "", name, directory ? "**" : ""));
	}
}

// One snapshot of the directory tree. Content edits reuse the scan results;
// additions, removals and ignore-file edits get a fresh snapshot.
export class Files {
	#templates;
	#globalData;

	constructor(config) {
		const { input, output, inputFile, inputGlob, data, includes, layouts } = config.directories;
		this.passthrough = new TemplatePassthrough(config);
		this.templateGlob = inputFile || inputGlob || `${input}**/*.{${TEMPLATE_EXTENSIONS.join(",")}}`;
		this.dataGlob = `${data}**/*.{json,js}`;
		this.ignoreFiles = new Set(["./.eleventyignore", `${input}.eleventyignore`, "./.gitignore"]);

		const ignored = new Set();
		for (const file of this.ignoreFiles) readIgnores(file, ignored);
		if (!dirContains(output, input)) ignored.add(`${output}**`);
		const dependencies = new Set();
		for (const dir of [includes, layouts, data]) {
			if (dir && dir !== input) dependencies.add(`${dir}**`);
		}

		// Layouts, data and static files trigger rebuilds but are not templates.
		this.templateIgnores = [...ignored, ...config.ignores, ...dependencies, ...this.passthrough.globs];
		this.watchIgnores = [...ignored, ...config.watchIgnores];
		this.watchTargets = [
			this.templateGlob,
			`${input}**/*${LOCAL_DATA_SUFFIX}`,
			...dependencies,
			...this.passthrough.globs,
			...this.ignoreFiles,
		];
	}

	getFiles() {
		return this.#templates ??= findFiles(this.templateGlob, this.templateIgnores)
			.then((files) => files.filter(isTemplate));
	}

	getGlobalDataFiles() {
		return this.#globalData ??= findFiles(this.dataGlob);
	}
}
