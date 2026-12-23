import { TEMPLATE_EXTENSIONS } from "./TemplateFileSlug.js";
import { CONFIG_FILE } from "./TemplateConfig.js";
import TemplatePassthrough from "./TemplatePassthrough.js";
import { collectIgnoreRules, dependencyPatterns } from "./Util/FileDiscovery.js";
import { dirContains } from "./Util/PathNormalizer.js";
import { findFiles } from "./Util/GlobMatcher.js";

// One snapshot of the directory tree. Content edits reuse the scan results;
// additions, removals and ignore-file edits get a fresh snapshot.
export class Files {
	#templates;
	#globalData;

	constructor(config) {
		const { input, output, data, includes, layouts } = config.directories;
		this.passthrough = new TemplatePassthrough(config);
		this.templateGlob = `${input}**/*.{${TEMPLATE_EXTENSIONS.join(",")}}`;
		this.dataGlob = `${data}**/*.{json,js}`;

		const { ignoreFiles, ignored } = collectIgnoreRules({ input, output });
		this.ignoreFiles = ignoreFiles;
		const dependencies = dependencyPatterns({ input, includes, layouts, data });

		// Layouts, data and static files trigger rebuilds but are not templates.
		this.templateIgnores = [...ignored, ...dependencies, ...this.passthrough.globs];
		this.watchIgnores = [...ignored];
		const watchTargets = new Set([input, CONFIG_FILE, ...this.ignoreFiles]);
		const addWatchTarget = (target) => {
			if (!target || dirContains(input, target)) return;
			if (!dirContains(output, input) && dirContains(output, target)) return;
			watchTargets.add(target);
		};
		for (const dir of [includes, layouts, data]) addWatchTarget(dir);
		for (const root of this.passthrough.watchRoots) addWatchTarget(root);
		this.watchTargets = [...watchTargets];
	}

	getFiles() {
		return this.#templates ??= findFiles(this.templateGlob, this.templateIgnores);
	}

	getGlobalDataFiles() {
		return this.#globalData ??= findFiles(this.dataGlob);
	}
}
