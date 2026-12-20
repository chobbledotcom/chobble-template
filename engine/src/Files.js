import { readFileSync } from "node:fs";

import { TemplatePath } from "@11ty/eleventy-utils";

import { createDebug } from "./Util/DebugLogUtil.js";
import DirContains from "./Util/DirContains.js";
import TemplateGlob from "./TemplateGlob.js";
import { LOCAL_DATA_SUFFIX } from "./Data/TemplateData.js";
import checkPassthroughCopyBehavior from "./Util/PassthroughCopyBehaviorCheck.js";

const debug = createDebug("Files");

export class Files {
	constructor({ templateConfig, extensionMap, fileSystemSearch, runMode }, passthroughManager) {
		this.templateConfig = templateConfig;
		this.config = templateConfig.getConfig();
		this.aggregateBench = this.config.benchmarkManager.get("Aggregate");
		this.fileSystemSearch = fileSystemSearch;
		this.runMode = runMode;
		this.passthroughManager = passthroughManager;

		const input = this.dirs.inputFile || this.dirs.inputGlob;
		this.templateGlobs = input ? TemplateGlob.map([input]) : extensionMap.getGlobs(this.inputDir);
		this.fileIgnores = this.getIgnores();
		this.extraIgnores = this.getIncludesAndDataDirs();
		this.uniqueIgnores = this.getIgnoreGlobs();
		this.config.events.emit("buildawesome.ignores", this.uniqueIgnores);
	}

	get dirs() {
		return this.templateConfig.directories;
	}

	get inputDir() {
		return this.dirs.input;
	}

	get outputDir() {
		return this.dirs.output;
	}

	get includesDir() {
		return this.dirs.includes;
	}

	get layoutsDir() {
		return this.dirs.layouts;
	}

	get dataDir() {
		return this.dirs.data;
	}

	get passthroughGlobs() {
		return this.passthroughManager.getConfigPathGlobs();
	}

	normalizeIgnoreEntry(entry) {
		if (!entry.startsWith("**/")) {
			return TemplateGlob.normalizePath(".", entry);
		}
		return entry;
	}

	getIgnoreGlobs() {
		let uniqueIgnores = new Set();
		for (let ignore of this.fileIgnores) {
			uniqueIgnores.add(ignore);
		}
		for (let ignore of this.extraIgnores) {
			uniqueIgnores.add(ignore);
		}

		for (let ignore of this.config.ignores) {
			uniqueIgnores.add(this.normalizeIgnoreEntry(ignore));
		}

		return Array.from(uniqueIgnores);
	}

	// v4.0.0-alpha.8 swapped from static to use existsCache
	getFileIgnores(ignoreFiles) {
		if (!Array.isArray(ignoreFiles)) {
			ignoreFiles = [ignoreFiles];
		}

		let ignores = [];
		for (let ignorePath of ignoreFiles) {
			ignorePath = TemplatePath.normalize(ignorePath);

			if (this.templateConfig.existsCache.exists(ignorePath)) {
				let ignoreContent = readFileSync(ignorePath, "utf8");
				if (ignoreContent) {
					let dir = TemplatePath.getDirFromFilePath(ignorePath);
					ignores = ignores.concat(this.normalizeIgnoreContent(dir, ignoreContent));
				}
			}
		}

		ignores.forEach((path) => debug(`${ignoreFiles} ignoring: ${path}`));

		return ignores;
	}

	// v4.0.0-alpha.8 swapped from static to use existsCache
	normalizeIgnoreContent(dir, ignoreContent) {
		let ignores = [];

		if (ignoreContent) {
			ignores = ignoreContent
				.split("\n")
				.map((line) => {
					return line.trim();
				})
				.filter((line) => {
					if (line.charAt(0) === "!") {
						debug(
							">>> When processing .gitignore/.eleventyignore, Eleventy does not currently support negative patterns but encountered one:",
						);
						debug(">>>", line);
						debug(
							"Follow along at https://github.com/11ty/buildawesome/issues/693 to track support.",
						);
					}

					// empty lines or comments get filtered out
					return line.length > 0 && line.charAt(0) !== "#" && line.charAt(0) !== "!";
				})
				.map((line) => {
					let path = TemplateGlob.normalizePath(dir, "/", line);
					path = TemplatePath.addLeadingDotSlash(TemplatePath.relativePath(path));

					if (this.templateConfig.existsCache.isDirectory(path)) {
						return path + "/**";
					}
					return path;
				});
		}

		return ignores;
	}

	getIgnores() {
		const files = new Set(this.getFileIgnores(this.getIgnoreFiles()));

		// Make sure output dir isn’t in the input dir (or it will ignore all input!)
		// input: . and output: . (skip ignore)
		// input: ./content and output . (skip ignore)
		// input: . and output: ./_site (add ignore)
		let outputContainsInputDir = DirContains(this.outputDir, this.inputDir);
		if (!outputContainsInputDir) {
			// both are already normalized in 3.0
			files.add(TemplateGlob.map(this.outputDir + "/**"));
		}

		return Array.from(files);
	}

	getIgnoreFiles() {
		const files = new Set([".eleventyignore", TemplatePath.join(this.inputDir, ".eleventyignore")]);
		if (this.config.useGitIgnore) files.add(".gitignore");
		return Array.from(files);
	}

	async getFiles() {
		const bench = this.aggregateBench.get("Searching the file system (templates)");
		bench.before();
		const globResults = await this.fileSystemSearch.search("templates", this.templateGlobs, {
			ignore: this.uniqueIgnores,
		});
		let paths = TemplatePath.addLeadingDotSlashArray(globResults);
		bench.after();

		return paths;
	}

	getIncrementalFileShapes(paths, incrementalFilePaths) {
		if (!incrementalFilePaths || incrementalFilePaths.length === 0) {
			return {};
		}

		let passthroughIncrementalPaths = this.passthroughManager.filterToPassthroughCopyFilesOnly(
			paths,
			incrementalFilePaths,
		);
		let shapes = {};

		for (let incrementalFilePath of incrementalFilePaths) {
			if (passthroughIncrementalPaths.includes(incrementalFilePath)) {
				shapes[incrementalFilePath] = "copy";
			} else if (paths.includes(incrementalFilePath)) {
				shapes[incrementalFilePath] = "template";
			}
			// otherwise: include/layout/unknown
		}

		return shapes;
	}

	/* For `eleventy --watch` */
	getGlobWatcherFiles() {
		let directoryGlobs = this.getIncludesAndDataDirs();

		let globs = this.templateGlobs;

		if (checkPassthroughCopyBehavior(this.config, this.runMode)) {
			return globs.concat(directoryGlobs);
		}

		// Revert to old passthroughcopy copy files behavior
		return globs.concat(this.passthroughGlobs).concat(directoryGlobs);
	}

	/* For `eleventy --watch` */
	getGlobWatcherTemplateDataFiles() {
		return [TemplateGlob.normalizePath(this.inputDir, `**/*${LOCAL_DATA_SUFFIX}`)];
	}

	/* Ignored by `eleventy --watch` */
	getGlobWatcherIgnores() {
		// convert to format without ! since they are passed in as a separate argument to glob watcher
		let entries = new Set(
			this.fileIgnores.map((ignore) => TemplatePath.stripLeadingDotSlash(ignore)),
		);

		for (let ignore of this.config.watchIgnores) {
			entries.add(this.normalizeIgnoreEntry(ignore));
		}

		// de-duplicated
		return Array.from(entries);
	}

	getIncludesAndDataDirs() {
		let rawPaths = new Set();
		rawPaths.add(this.includesDir);
		if (this.layoutsDir) {
			rawPaths.add(this.layoutsDir);
		}
		rawPaths.add(this.dataDir);

		return Array.from(rawPaths)
			.filter((entry) => {
				// never ignore the input directory (even if config file returns "" for these)
				return entry && entry !== this.inputDir;
			})
			.map((entry) => {
				return TemplateGlob.map(entry + "**");
			});
	}
}
