import { TemplatePath } from "@11ty/eleventy-utils";
import pkg from "../package.json" with { type: "json" };

import chalk from "./Adapters/Packages/chalk.js";

import TemplateData from "./Data/TemplateData.js";
import TemplateWriter from "./TemplateWriter.js";
import ExtensionMap from "./ExtensionMap.js";
import { ErrorHandler } from "./Errors/ErrorHandler.js";
import TemplateConfig, { CONFIG_FILE } from "./TemplateConfig.js";
import eventBus from "./EventBus.js";

/* Utils */
import { createDebug } from "./Util/DebugLogUtil.js";
import { readableFileSize } from "./Util/FileSize.js";
import simplePlural from "./Util/Pluralize.js";
import ConsoleLogger from "./Util/ConsoleLogger.js";
import ProjectDirectories from "./Util/ProjectDirectories.js";

const debug = createDebug("Core");

export class CoreMinimal {
	/** @type {ConsoleLogger|undefined} */
	#logger;
	/** @type {ProjectDirectories|undefined} */
	#directories;
	/** @type {boolean|undefined} */
	#verboseOverride;
	/** @type {boolean} */
	#isVerboseMode = true;
	/** @type {boolean|undefined} */
	#preInitVerbose;
	/** @type {boolean} */
	#hasConfigInitialized = false;
	/** @type {boolean} */
	#needsInit = true;
	/** @type {Promise|undefined} */
	#initPromise;
	/** @type {ErrorHandler|undefined} */
	#errorHandler;
	/** @type {Map} */
	#privateCaches = new Map();

	constructor(options = {}) {
		this.options = options;

		/**
		 * @type {'cli'|'script'}
		 * @description Called via CLI (`cli`) or Programmatically (`script`)
		 * @default "script"
		 */
		this.source = options.source || "script";

		/**
		 * @type {string}
		 * @description One of build, serve, or watch
		 * @default "build"
		 */
		this.runMode = options.runMode || "build";

		/**
		 * @type {boolean}
		 * @description Is Eleventy running in dry mode?
		 * @default false
		 */
		this.isDryRun = options.dryRun ?? false;

		/**
		 * @type {boolean}
		 * @description Is this an incremental build? (only operates on a subset of input files)
		 * @default false
		 */
		this.isIncremental = false;

		/**
		 * @type {Number}
		 * @description Number of builds run on this instance.
		 * @default 0
		 */
		this.buildCount = 0;

		/**
		 * @type {Number}
		 * @description The timestamp of Eleventy start.
		 */
		this.start = this.getNewTimestamp();
	}

	static getVersion() {
		return pkg.version;
	}

	async initializeConfig() {
		this.eleventyConfig = new TemplateConfig(this.directories, this.logger);

		// Debug mode should always run quiet (all output goes to debug logger)
		if (process.env.DEBUG) {
			this.#verboseOverride = false;
		} else if (this.options.quietMode === true || this.options.quietMode === false) {
			this.#verboseOverride = !this.options.quietMode;
		}

		// Moved before config merges: https://github.com/11ty/eleventy/issues/3316
		if (this.#verboseOverride === true || this.#verboseOverride === false) {
			this.eleventyConfig.userConfig._setQuietModeOverride(!this.#verboseOverride);
		}

		// Site modules read these at import time.
		this.env = {
			source: this.source,
			runMode: this.runMode,
			config: TemplatePath.absolutePath(CONFIG_FILE),
			root: TemplatePath.getWorkingDir(),
		};
		process.env.ELEVENTY_VERSION = pkg.version;
		process.env.ELEVENTY_ROOT = this.env.root;
		process.env.ELEVENTY_SOURCE = this.source;
		process.env.ELEVENTY_RUN_MODE = this.runMode;

		await this.eleventyConfig.init();
		this.config = this.eleventyConfig.getConfig();

		/**
		 * @type {object}
		 * @description Singleton BenchmarkManager instance
		 */
		this.bench = this.config.benchmarkManager;
		this.bench.setLogger(this.logger);

		if (performance) {
			debug("Eleventy warm up time: %o (ms)", performance.now());
		}

		this.#hasConfigInitialized = true;

		// after #hasConfigInitialized above
		this.setIsVerbose(this.#preInitVerbose ?? !this.config.quietMode);
	}

	getNewTimestamp() {
		if (performance) {
			return performance.now();
		}
		return new Date().getTime();
	}

	/** @type {ProjectDirectories} */
	get directories() {
		if (!this.#directories) {
			this.#directories = new ProjectDirectories();
			this.#directories.setInput(this.options.input, this.options.inputDir);
			this.#directories.setOutput(this.options.output);
		}

		return this.#directories;
	}

	/** @type {string} */
	get input() {
		return this.directories.inputFile || this.directories.input;
	}

	/** @type {string} */
	get inputFile() {
		return this.directories.inputFile;
	}

	/** @type {string} */
	get inputDir() {
		return this.directories.input;
	}

	// Not used internally, removed in 3.0.
	setInputDir() {
		throw new Error(
			"The setInputDir method was removed in 3.0. Use the inputDir option passed to the constructor.",
		);
	}

	/** @type {string} */
	get outputDir() {
		return this.directories.output;
	}

	/**
	 * Updates the dry-run mode (whether or not to write files).
	 *
	 * @param {boolean} isDryRun - Shall we run in dry mode?
	 */
	setDryRun(isDryRun) {
		this.isDryRun = !!isDryRun;
	}

	/**
	 * Sets the incremental build mode.
	 *
	 * @param {boolean} isIncremental - Shall we run in incremental build mode and only write the files that trigger watch updates
	 */
	setIncrementalBuild(isIncremental) {
		this.isIncremental = Boolean(isIncremental);
	}

	async restart() {
		debug("Restarting.");
		this.start = this.getNewTimestamp();

		this.bench.reset();
	}

	#cache(key, inst) {
		if (!("caches" in inst)) {
			throw new Error("To use #cache you need a `caches` getter object");
		}

		// Restore from cache
		if (this.#privateCaches.has(key)) {
			let c = this.#privateCaches.get(key);
			for (let cacheKey in c) {
				inst[cacheKey] = c[cacheKey];
			}
		} else {
			// Set cache
			let c = {};
			for (let cacheKey of inst.caches || []) {
				c[cacheKey] = inst[cacheKey];
			}
			this.#privateCaches.set(key, c);
		}
	}

	async init() {
		if (!this.#hasConfigInitialized) {
			await this.initializeConfig();
		} else {
			// Note: Global event bus is different from user config event bus
			this.config.events.reset();
		}

		await this.config.events.emit("buildawesome.config", this.eleventyConfig);

		if (this.env) {
			await this.config.events.emit("buildawesome.env", this.env);
		}

		this.extensionMap = new ExtensionMap(this.eleventyConfig);
		await this.config.events.emit("buildawesome.extensionmap", this.extensionMap);

		this.templateData = new TemplateData(this.eleventyConfig, this.fileSystemSearch, this.env);

		// Note these directories are all project root relative
		this.config.events.emit("buildawesome.directories", this.directories.getUserspaceInstance());

		this.writer = new TemplateWriter(this.templateData, this.eleventyConfig);
		this.writer.logger = this.logger;

		this.#cache("TemplateWriter", this.writer);

		this.writer.extensionMap = this.extensionMap;

		let debugStr = `Directories:
  Input:
    Directory: ${this.directories.input}
    File: ${this.directories.inputFile || false}
    Glob: ${this.directories.inputGlob || false}
  Data: ${this.directories.data}
  Includes: ${this.directories.includes}
  Layouts: ${this.directories.layouts || false}
  Output: ${this.directories.output}
Template Formats: ${this.extensionMap.extensions.join(",")}
Verbose Output: ${this.verboseMode}`;
		debug(debugStr);

		this.writer.setDryRun(this.isDryRun);

		this.#needsInit = false;
	}

	/** @param {boolean} value */
	set verboseMode(value) {
		this.setIsVerbose(value);
	}

	/** @type {boolean} */
	get verboseMode() {
		return this.#isVerboseMode;
	}

	/** @type {ConsoleLogger} */
	get logger() {
		if (!this.#logger) {
			this.#logger = new ConsoleLogger();
			this.#logger.isVerbose = this.verboseMode;
		}

		return this.#logger;
	}

	/** @param {ConsoleLogger} logger */
	set logger(logger) {
		this.#logger = logger;
		this.eleventyConfig.userConfig.logger = logger;
	}

	disableLogger() {
		this.logger.overrideLogger(false);
	}

	/** @type {ErrorHandler} */
	get errorHandler() {
		if (!this.#errorHandler) {
			this.#errorHandler = new ErrorHandler();
			this.#errorHandler.logger = this.logger;
		}

		return this.#errorHandler;
	}

	/**
	 * Updates the verbose mode (logs more detailed information).
	 *
	 * @method
	 * @param {boolean} isVerbose - Shall we run in verbose mode?
	 */
	setIsVerbose(isVerbose) {
		if (!this.#hasConfigInitialized) {
			this.#preInitVerbose = !!isVerbose;
			return;
		}

		// always defer to --quiet if override happened
		isVerbose = this.#verboseOverride ?? !!isVerbose;

		this.#isVerboseMode = isVerbose;

		if (this.logger) {
			this.logger.isVerbose = isVerbose;
		}
	}

	/**
	 * Resets the config
	 *
	 * @method
	 */
	async resetConfig() {
		this.#hasConfigInitialized = false;
		this.#directories = undefined;
		this.#privateCaches.clear();
		eventBus.emit("buildawesome.compilecachereset");
	}

	/*
	 * If the active queue has a mix of template/non-template files (includes, etc), swap to run a full build
	 */
	isIncrementalBuildPossible(queuedFiles = []) {
		let hasNonTemplateFiles = Boolean(
			queuedFiles.find((path) => !this.directories.isTemplateFile(path)),
		);
		if (hasNonTemplateFiles) {
			return false;
		}

		return true;
	}

	async write() {
		if (this.#needsInit) {
			if (!this.#initPromise) {
				this.#initPromise = this.init();
			}
			await this.#initPromise.then(() => {
				// #needsInit also set to false at the end of `init()`
				this.#needsInit = false;
				this.#initPromise = undefined;
			});
		}

		if (!this.writer) {
			throw new Error(
				"Internal error: Eleventy didn’t run init() properly and wasn’t able to create a TemplateWriter.",
			);
		}

		let incrementalFiles = this.watchQueue?.getActiveQueue() || [];
		if (this.isIncremental && this.isIncrementalBuildPossible(incrementalFiles)) {
			// This really controls whether a build is incremental or not (internally)
			this.writer.setIncrementalFiles(incrementalFiles);
		}

		let hasError = false;

		try {
			let directories = this.directories.getUserspaceInstance();
			let eventsArg = {
				directories,

				// v3.0.0-alpha.6, changed to use `directories` instead (this was only used by serverless plugin)
				inputDir: directories.input,

				// Deprecated (not normalized) use `directories` instead.
				dir: this.config.dir,

				runMode: this.runMode,
				outputMode: "fs",
				incremental: this.isIncremental,
			};

			await this.config.events.emit("buildawesome.before", eventsArg);

			let { passthroughCopy, templates } = await this.writer.write();
			eventsArg.results = templates;

			this.writer.resetIncremental();

			eventsArg.uses = this.eleventyConfig.usesGraph.map;
			await this.config.events.emit("buildawesome.after", eventsArg);

			this.buildCount++;
			return [passthroughCopy, templates];
		} catch (error) {
			hasError = true;

			// Issue #2405: Don’t change the exitCode for programmatic scripts
			let errorSeverity = this.source === "script" ? "error" : "fatal";
			this.errorHandler.once(errorSeverity, error, "Problem writing Eleventy templates");

			throw error;
		} finally {
			this.bench.finish();

			this.logger.logWithOptions({
				message: this.logFinished(),
				color: hasError ? "red" : "green",
				force: true,
			});
		}
	}

	/**
	 * Logs some statistics after a complete run.
	 *
	 * @returns {string} ret - The log message.
	 */
	logFinished() {
		if (!this.writer) {
			throw new Error(
				"Internal error: missing TemplateWriter instance. Make sure you call init() to create it.",
			);
		}

		let ret = [];

		let {
			copyCount,
			copySize,
			skipCount,
			writeCount,
			// renderCount, // files that render (costly) but may not write to disk
		} = this.writer.getMetadata();

		let slashRet = [];

		if (copyCount) {
			debug("Total passthrough copy aggregate size: %o", readableFileSize(copySize));
			slashRet.push(`Copied ${chalk.bold(copyCount)}`);
		}

		slashRet.push(
			`Wrote ${chalk.bold(writeCount)} ${simplePlural(writeCount, "file", "files")}${
				skipCount ? ` (skipped ${skipCount})` : ""
			}`,
		);

		// slashRet.push(
		// 	`${renderCount} rendered`
		// )

		if (slashRet.length) {
			ret.push(slashRet.join(" "));
		}

		let time = (this.getNewTimestamp() - this.start) / 1000;
		ret.push(
			`in ${chalk.bold(time.toFixed(2))} ${simplePlural(time.toFixed(2), "second", "seconds")}`,
		);

		const cfgStr = `, ${TemplatePath.stripLeadingDotSlash(CONFIG_FILE)}`;
		// More than 1 second total, show estimate of per-template time
		if (time >= 1 && writeCount > 1) {
			ret.push(
				chalk.gray(`(${((time * 1000) / writeCount).toFixed(1)}ms each, v${pkg.version}${cfgStr})`),
			);
		} else {
			ret.push(chalk.gray(`(v${CoreMinimal.getVersion()}${cfgStr})`));
		}

		return ret.join(" ");
	}
}
