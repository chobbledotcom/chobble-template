import { TemplatePath } from "@11ty/eleventy-utils";
import pkg from "../package.json" with { type: "json" };
import chalk from "./Adapters/Packages/chalk.js";
import TemplateData from "./Data/TemplateData.js";
import BaseError from "./Errors/BaseError.js";
import { ErrorHandler } from "./Errors/ErrorHandler.js";
import eventBus from "./EventBus.js";
import ExtensionMap from "./ExtensionMap.js";
import { Files } from "./Files.js";
import FileSystemSearch from "./FileSystemSearch.js";
import TemplateConfig, { CONFIG_FILE } from "./TemplateConfig.js";
import TemplatePassthroughManager from "./TemplatePassthroughManager.js";
import TemplateWriter from "./TemplateWriter.js";
import ConsoleLogger from "./Util/ConsoleLogger.js";
import { createDebug } from "./Util/DebugLogUtil.js";
import { readableFileSize } from "./Util/FileSize.js";
import { isGlobMatch } from "./Util/GlobMatcher.js";
import checkPassthroughCopyBehavior from "./Util/PassthroughCopyBehaviorCheck.js";
import ProjectDirectories from "./Util/ProjectDirectories.js";
import { WatchedModules } from "./Util/ProjectModules.js";

const debug = createDebug("Core");

export default class Core {
	#logger = new ConsoleLogger();
	#errors = new ErrorHandler();
	#modules;
	#templates;
	#watcher;
	#pending;
	#timer;
	#building = false;
	#closing;

	constructor(options = {}) {
		this.options = options;
		this.runMode = options.runMode ?? "build";
		this.incremental = options.incremental ?? false;
		this.#errors.logger = this.#logger;
		this.env = {
			source: options.source ?? "script",
			runMode: this.runMode,
			config: TemplatePath.absolutePath(CONFIG_FILE),
			root: TemplatePath.getWorkingDir(),
		};
	}

	static getVersion() {
		return pkg.version;
	}

	// The file index and cached templates belong to one configuration, not
	// to an individual build. Neither can survive a change of directories.
	async #configure() {
		const directories = new ProjectDirectories();
		directories.setInput(this.options.input, this.options.inputDir);
		directories.setOutput(this.options.output);
		const config = new TemplateConfig(directories, this.#logger);
		const quiet = process.env.DEBUG ? true : this.options.quietMode;
		if (quiet !== undefined) config.userConfig._setQuietModeOverride(quiet);

		// Site modules read these at import time.
		process.env.ELEVENTY_VERSION = pkg.version;
		process.env.ELEVENTY_ROOT = this.env.root;
		process.env.ELEVENTY_SOURCE = this.env.source;
		process.env.ELEVENTY_RUN_MODE = this.runMode;
		await config.init();
		this.eleventyConfig = config;
		this.config = config.getConfig();
		this.#logger.isVerbose = !this.config.quietMode;
		this.config.benchmarkManager.setLogger(this.#logger);
		this.fileSystemSearch = new FileSystemSearch();
		if (this.#modules) this.#templates = new Map();

		if (this.runMode === "serve") {
			const { default: Serve } = await import("./Serve.js");
			this.eleventyServe ??= new Serve();
			this.eleventyServe.logger = this.#logger;
			this.eleventyServe.eleventyConfig = config;
			this.eleventyServe.setOutputDir(directories.output);
		}
	}

	async #createWriter(changes) {
		const { events, directories } = this.config;
		await events.emit("buildawesome.config", this.eleventyConfig);
		await events.emit("buildawesome.env", this.env);
		const extensionMap = new ExtensionMap(this.eleventyConfig);
		await events.emit("buildawesome.extensionmap", extensionMap);
		const templateData = new TemplateData(this.eleventyConfig, this.fileSystemSearch, this.env);
		await events.emit("buildawesome.directories", directories);

		// A layout, include or global data change requires a full build.
		const incremental = this.incremental &&
			changes.every((file) => this.eleventyConfig.directories.isTemplateFile(file));
		const build = {
			templateConfig: this.eleventyConfig,
			templateData,
			templates: this.#templates,
			extensionMap,
			fileSystemSearch: this.fileSystemSearch,
			runMode: this.runMode,
			dryRun: this.options.dryRun ?? false,
			incrementalFiles: incremental ? changes : [],
		};
		const copies = new TemplatePassthroughManager(build);
		this.files = new Files(build, copies);
		if (checkPassthroughCopyBehavior(this.config, this.runMode)) {
			this.eleventyServe.watchPassthroughCopy(this.files.passthroughGlobs);
		}
		return new TemplateWriter(build, this.files);
	}

	async write() {
		return this.#build([]);
	}

	async #build(changes, reset = false) {
		const start = performance.now();
		if (!this.config || reset) {
			await this.#configure();
		} else {
			this.config.benchmarkManager.reset();
			this.config.events.reset();
		}
		const writer = await this.#createWriter(reset ? [] : changes);
		const { events, directories } = this.config;
		const details = {
			directories,
			inputDir: directories.input,
			dir: this.config.dir,
			runMode: this.runMode,
			outputMode: "fs",
			incremental: this.incremental,
		};
		let color = "green";
		try {
			await events.emit("buildawesome.before", details);
			const { passthroughCopy, templates } = await writer.write();
			details.results = templates;
			details.uses = this.eleventyConfig.usesGraph.map;
			await events.emit("buildawesome.after", details);
			return [passthroughCopy, templates];
		} catch (error) {
			color = "red";
			const severity = this.env.source === "cli" ? "fatal" : "error";
			this.#errors.once(severity, error, "Problem writing Eleventy templates");
			throw error;
		} finally {
			this.config.benchmarkManager.finish();
			this.#logBuild(writer.getMetadata(), performance.now() - start, color);
		}
	}

	#logBuild({ copyCount, copySize, skipCount, writeCount }, elapsed, color) {
		if (copyCount) debug("Total passthrough copy aggregate size: %o", readableFileSize(copySize));
		const copied = copyCount ? `Copied ${chalk.bold(copyCount)} ` : "";
		const written = `Wrote ${chalk.bold(writeCount)} ${writeCount === 1 ? "file" : "files"}`;
		const skipped = skipCount ? ` (skipped ${skipCount})` : "";
		const duration = chalk.bold((elapsed / 1000).toFixed(2));
		const average = elapsed >= 1000 && writeCount > 1 ? `${(elapsed / writeCount).toFixed(1)}ms each, ` : "";
		const version = chalk.gray(`(${average}v${pkg.version}, ${TemplatePath.stripLeadingDotSlash(CONFIG_FILE)})`);
		this.#logger.logWithOptions({
			message: `${copied}${written}${skipped} in ${duration} seconds ${version}`,
			color,
			force: true,
		});
	}

	async watch() {
		this.#modules = new WatchedModules();
		this.#pending = new Map();
		try {
			await this.write();
			await this.#startWatch();
			this.#logger.forceLog("Waiting…");
		} catch (error) {
			await this.close();
			throw error;
		}
	}

	async #startWatch() {
		const { Watch } = await import("./Watch.js");
		await this.#watcher?.close();
		if (this.#closing) return;
		const watcher = new Watch(this.eleventyConfig);
		this.#watcher = watcher;
		watcher.watchTargets(new Set([
			...this.config.additionalWatchTargets,
			...this.files.getGlobWatcherFiles(),
			...this.files.getIgnoreFiles(),
			...this.files.getGlobWatcherTemplateDataFiles(),
			...this.#modules.files(),
		]));
		watcher.addIgnores(this.files.getGlobWatcherIgnores());
		await watcher.start();
		for (const event of ["add", "change", "unlink"]) {
			watcher.on(event, (path) => this.#enqueue(event, path));
		}
	}

	#enqueue(event, path) {
		if (this.#closing) return;
		const file = TemplatePath.standardizeFilePath(path);
		if (!this.eleventyServe?.isEmulatedPassthroughCopyMatch(path)) {
			const action = { add: "added", change: "changed", unlink: "deleted" }[event];
			this.#logger.forceLog(`File ${action}: ${TemplatePath.stripLeadingDotSlash(file)}`);
		}
		// An add followed by a change still needs inserting into the file index.
		if (event !== "change" || !this.#pending.has(file)) this.#pending.set(file, event);
		if (this.#building) return;
		clearTimeout(this.#timer);
		this.#timer = setTimeout(() => this.#drain(), this.config.watchThrottleWaitTime);
	}

	async #drain() {
		this.#building = true;
		try {
			// A build owns a snapshot. Edits received while it runs form the next batch.
			while (this.#pending.size && !this.#closing) {
				const batch = this.#pending;
				this.#pending = new Map();
				try {
					await this.#rebuild(batch);
					await this.config.events.emit("buildawesome.afterwatch");
				} catch (error) {
					if (this.env.source === "cli" || !(error instanceof BaseError)) throw error;
					this.#errors.once("error", error, "Eleventy watch error");
					await this.eleventyServe?.sendError({ error });
				}
			}
			if (!this.#closing) this.#logger.forceLog("Waiting…");
		} catch (error) {
			this.#errors.once("fatal", error, "Eleventy fatal watch error");
			await this.close();
		} finally {
			this.#building = false;
		}
	}

	async #rebuild(batch) {
		const changes = Array.from(batch.keys());
		const affected = this.#modules.invalidate(changes);
		const globs = Array.from(this.config.watchTargetsConfigReset, (target) =>
			TemplatePath.convertToRecursiveGlobSync(target),
		);
		const reset = affected.has(CONFIG_FILE) || changes.some((file) => isGlobMatch(file, globs));
		for (const [file, event] of batch) {
			if (event === "add") this.fileSystemSearch.add(file);
			if (event === "unlink") {
				this.fileSystemSearch.delete(file);
				this.#templates.delete(file);
			}
			this.eleventyConfig.existsCache.set(file, event !== "unlink");
			await eventBus.emit("buildawesome.resourcemodified", file);
		}
		this.#logger.forceLog(`Build starting…${reset ? " (configuration reset)" : ""}`);
		await this.config.events.emit("buildawesome.beforewatch", changes);
		if (reset) {
			await this.config.events.emit("buildawesome.reset");
			await eventBus.emit("buildawesome.compilecachereset");
			this.eleventyServe?.resetConfig();
		}
		const [copies, templates] = await this.#build(changes, reset);
		if (this.#closing) return;
		if (reset) await this.#startWatch();
		else this.#watcher.watchTargets(this.#modules.takeNewFiles());
		await this.eleventyServe?.reload(changes, copies, templates);
	}

	serve(port) {
		return this.eleventyServe.serve(port);
	}

	close() {
		if (!this.#closing) {
			clearTimeout(this.#timer);
			this.#modules?.close();
			this.#closing = Promise.all([this.eleventyServe?.close(), this.#watcher?.close()]);
		}
		return this.#closing;
	}
}

export { default as RenderPlugin } from "./Plugins/RenderPlugin.js";
export { default as HtmlBasePlugin } from "./Plugins/HtmlBasePlugin.js";
