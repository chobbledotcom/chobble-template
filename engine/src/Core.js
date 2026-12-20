import { TemplatePath } from "@11ty/eleventy-utils";

import { CoreFs } from "./CoreFs.js";
import Serve from "./Serve.js";
import { Watch } from "./Watch.js";
import WatchQueue from "./WatchQueue.js";
import { CONFIG_FILE } from "./TemplateConfig.js";
import { WatchedModules } from "./Util/ProjectModules.js";
import BaseError from "./Errors/BaseError.js";

// Utils
import { createDebug } from "./Util/DebugLogUtil.js";
import checkPassthroughCopyBehavior from "./Util/PassthroughCopyBehaviorCheck.js";
import PathPrefixer from "./Util/PathPrefixer.js";
import { isGlobMatch } from "./Util/GlobMatcher.js";
import eventBus from "./EventBus.js";

const debug = createDebug("Core");

export default class Core extends CoreFs {
	/** @type {boolean} */
	#isStopping = false;

	/** @type {WatchQueue} */
	#watchQueue;

	#watchDelay;
	#interrupted = false;

	get watchQueue() {
		if (!this.#watchQueue) {
			this.#watchQueue = new WatchQueue();
		}
		return this.#watchQueue;
	}

	async initializeConfig() {
		if (this.runMode !== "build") this.modules ??= new WatchedModules();
		await super.initializeConfig();

		// Careful to make sure the previous server closes on SIGINT, issue #3873
		if (!this.eleventyServe) {
			/** @type {object} */
			this.eleventyServe = new Serve();
		}

		this.eleventyServe.logger = this.logger;
		this.eleventyServe.eleventyConfig = this.eleventyConfig;
	}

	async resetConfig() {
		await super.resetConfig();

		// TODO set this.eleventyServe with this.getChokidarConfig()
		if (checkPassthroughCopyBehavior(this.config, this.runMode)) {
			this.eleventyServe.resetConfig();
		}
	}

	/**
	 * Starts Eleventy.
	 */
	async init() {
		try {
			await super.init();
		} catch (error) {
			this.modules?.close();
			this.modules = undefined;
			throw error;
		}

		// eleventyServe is always available, even when not in --serve mode
		// TODO directorynorm
		this.eleventyServe.setOutputDir(this.outputDir);

		if (checkPassthroughCopyBehavior(this.config, this.runMode)) {
			this.eleventyServe.watchPassthroughCopy(
				this.eleventyFiles.getGlobWatcherFilesForPassthroughCopy(),
			);
		}
	}

	/**
	 * @param {string} changedFilePath - File that triggered a re-run (added or modified)
	 */
	#resetFileInWatchQueue(changedFilePath) {
		// v3.1.0: `eleventy.templateModified` is no longer used internally
		// v4.0.0-alpha.8 `eleventy.templateModified` event removed

		// These listeners are *global*, not cleared even on config reset (v4.0.0-alpha.8 removed some arguments here)
		eventBus.emit("buildawesome.resourcemodified", changedFilePath);

		this.config.events.emit("buildawesome#templatemodified", changedFilePath);
	}

	#shouldResetConfig(queue) {
		const affected = this.modules.invalidate(queue);
		if (affected.has(CONFIG_FILE)) return true;
		const globs = Array.from(this.config.watchTargetsConfigReset, (target) =>
			TemplatePath.convertToRecursiveGlobSync(target),
		);
		return globs.length > 0 && queue.some((file) => isGlobMatch(file, globs));
	}

	async #rewatch() {
		if (this.watchQueue.isBuildRunning()) {
			// this.logger.forceLog("Waiting for previous build to finish…");
			return;
		}

		this.watchQueue.startBuild();

		let queue = this.watchQueue.getActiveQueue();
		let isResetConfig = this.#shouldResetConfig(queue);

		for (let p of queue) {
			this.#resetFileInWatchQueue(p, isResetConfig);
		}

		this.logger.forceLog(
			`Build starting${queue.length > 1 ? ` (${queue.length} queued changes)` : ""}…` +
				(isResetConfig ? " (configuration reset)" : ""),
		);

		await this.config.events.emit("buildawesome.beforewatch", queue);

		// reset and reload global configuration
		if (isResetConfig) {
			// important: run this before config resets otherwise the handlers will disappear.
			await this.config.events.emit("buildawesome.reset");
			await this.resetConfig();
		}

		await this.restart();
		await this.init();

		try {
			let [passthroughCopyResults, templateResults] = await this.write();

			if (isResetConfig) {
				await this.startWatch();
			} else {
				this.watcher.watchTargets(this.modules.takeNewFiles());
			}

			// Is a CSS input file and is not in the includes folder
			// TODO check output path file extension of this template (not input path)
			// TODO add additional API for this, maybe a config callback?
			let onlyCssChanges = this.watchQueue.hasAllQueueFiles((path) => {
				return (
					path.endsWith(".css") &&
					// TODO how to make this work with relative includes?
					!TemplatePath.startsWithSubPath(path, this.eleventyFiles.getIncludesDir())
				);
			});

			// Maps passthrough copy files to output URLs for CSS live reload
			let stylesheetUrls = new Set();
			for (let entry of passthroughCopyResults) {
				for (let filepath in entry.map) {
					if (
						filepath.endsWith(".css") &&
						queue.includes(TemplatePath.addLeadingDotSlash(filepath))
					) {
						stylesheetUrls.add(
							"/" + TemplatePath.stripLeadingSubPath(entry.map[filepath], this.outputDir),
						);
					}
				}
			}

			let normalizedPathPrefix = PathPrefixer.normalizePathPrefix(this.config.pathPrefix);
			let matchingTemplates = templateResults
				.flat()
				.filter((entry) => Boolean(entry))
				.map((entry) => {
					// only `url`, `inputPath`, and `content` are used: https://github.com/11ty/eleventy-dev-server/blob/1c658605f75224fdc76f68aebe7a412eeb4f1bc9/client/reload-client.js#L140
					entry.url = PathPrefixer.joinUrlParts(normalizedPathPrefix, entry.url);
					delete entry.rawInput; // Issue #3481
					return entry;
				});

			await this.eleventyServe.reload({
				files: queue,
				subtype: onlyCssChanges ? "css" : undefined,
				build: {
					stylesheets: Array.from(stylesheetUrls),
					templates: matchingTemplates,
				},
			});
		} catch (error) {
			if (this.source === "cli") {
				throw error;
			}
			await this.eleventyServe.sendError({ error });
		}

		this.watchQueue.finishBuild();

		// Re-fetch
		let pendingQueue = this.watchQueue.getPendingQueue();
		if (pendingQueue.length > 0) {
			await this.#rewatch();
		} else if (!this.#interrupted) {
			// also logs in startWatch for initial build
			this.logger.forceLog(`Waiting…`);
		}
	}

	/*
	 * SIGINT
	 */
	interrupt() {
		this.#interrupted = true;

		// Clear the queue to prevent additional builds
		this.watchQueue.reset();
	}

	/**
	 * @returns {module:11ty/eleventy/src/Benchmark/BenchmarkGroup~BenchmarkGroup}
	 */
	get watcherBench() {
		return this.bench.get("Watcher");
	}

	async waitThrottle() {
		if (this.#watchDelay) {
			clearTimeout(this.#watchDelay);
		}

		if (this.config.watchThrottleWaitTime > 0) {
			let { promise, resolve } = Promise.withResolvers();

			this.#watchDelay = setTimeout(resolve, this.config.watchThrottleWaitTime);

			return promise;
		}
	}

	// Triggers when files are modified on file system
	async triggerWatchRunForPath(path) {
		this.watchQueue.addToPendingQueue(path);

		await this.waitThrottle();

		try {
			await this.#rewatch();
			await this.config.events.emit("buildawesome.afterwatch");
		} catch (e) {
			if (this.source === "cli") {
				// A rebuild happens after the CLI has returned. Stop watching on failure.
				this.interrupt();
				this.errorHandler.once("fatal", e, "Eleventy fatal watch error");
				await this.close();
				return;
			}

			this.watchQueue.finishBuild();
			if (e instanceof BaseError) {
				this.errorHandler.error(e, "Eleventy watch error");
			} else {
				this.errorHandler.fatal(e, "Eleventy fatal watch error");
				await this.close();
			}
		}
	}

	/**
	 * Set up watchers and benchmarks.
	 *
	 * @async
	 * @method
	 */
	async startWatch() {
		await this.watcher?.close();
		const targets = new Set([
			...this.config.additionalWatchTargets,
			...this.eleventyFiles.getGlobWatcherFiles(),
			...this.eleventyFiles.getIgnoreFiles(),
			...this.eleventyFiles.getGlobWatcherTemplateDataFiles(),
			...this.modules.files(),
		]);
		const ignores = this.eleventyFiles.getGlobWatcherIgnores();
		debug("Watching for changes to: %o", targets);

		this.watcher = new Watch(this.eleventyConfig);
		this.watcher.watchTargets(targets);
		this.watcher.addIgnores(ignores);

		await this.watcher.start();

		// This logs in #rewatch for rebuilds
		if (this.buildCount <= 1) {
			this.logger.forceLog("Waiting…");
		}

		this.watcher.on("change", async (path) => {
			// Emulated passthrough copy logs from the server
			if (!this.eleventyServe.isEmulatedPassthroughCopyMatch(path)) {
				this.logger.forceLog(
					`File changed: ${TemplatePath.stripLeadingDotSlash(TemplatePath.standardizeFilePath(path))}${this.watchQueue.isBuildRunning() ? " (queued for next build)" : ""}`,
				);
			}

			// don’t await
			this.triggerWatchRunForPath(path);
		});

		this.watcher.on("add", async (path) => {
			// Emulated passthrough copy logs from the server
			if (!this.eleventyServe.isEmulatedPassthroughCopyMatch(path)) {
				this.logger.forceLog(
					`File added: ${TemplatePath.stripLeadingDotSlash(TemplatePath.standardizeFilePath(path))}${this.watchQueue.isBuildRunning() ? " (queued for next build)" : ""}`,
				);
			}

			this.fileSystemSearch.add(path);
			// don’t await
			this.triggerWatchRunForPath(path);
		});

		this.watcher.on("unlink", async (path) => {
			// Emulated passthrough copy logs from the server
			if (!this.eleventyServe.isEmulatedPassthroughCopyMatch(path)) {
				this.logger.forceLog(
					`File deleted: ${TemplatePath.stripLeadingDotSlash(TemplatePath.standardizeFilePath(path))}${this.watchQueue.isBuildRunning() ? " (queued for next build)" : ""}`,
				);
			}

			this.fileSystemSearch.delete(path);
			// don’t await
			this.triggerWatchRunForPath(path);
		});
	}

	/**
	 * Start watching files
	 *
	 * @async
	 * @method
	 */
	async watch() {
		this.watcherBench.setMinimumThresholdMs(500);
		this.watcherBench.reset();

		await this.write();

		let initWatchBench = this.watcherBench.get("Start up --watch");
		initWatchBench.before();

		await this.startWatch();

		initWatchBench.after();

		this.watcherBench.finish("Watch");
	}

	async close() {
		// Prevent multiple invocations.
		if (this.#isStopping) {
			return this.#isStopping;
		}

		debug("Cleaning up chokidar and server instances, if they exist.");
		this.modules?.close();
		this.modules = undefined;
		this.#isStopping = Promise.all([this.eleventyServe.close(), this.watcher?.close()]).then(() => {
			this.#isStopping = false;
		});

		return this.#isStopping;
	}

	/**
	 * Serve Eleventy on this port.
	 *
	 * @param {Number} port - The HTTP port to serve Eleventy from.
	 */
	async serve(port) {
		// Port is optional and in this case likely via --port on the command line
		// May defer to configuration API options `port` property
		return this.eleventyServe.serve(port);
	}
}

export { default as RenderPlugin } from "./Plugins/RenderPlugin.js";
export { default as HtmlBasePlugin } from "./Plugins/HtmlBasePlugin.js";
