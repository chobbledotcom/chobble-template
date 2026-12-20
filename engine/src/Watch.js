import { TemplatePath } from "@11ty/eleventy-utils";
import chokidar from "chokidar";

import { createDebug } from "./Util/DebugLogUtil.js";
import { isGlobMatch } from "./Util/GlobMatcher.js";
import { GlobStripper } from "./Util/GlobStripper.js";

const debug = createDebug("Watch");

export class Watch {
	/** @type {module:chokidar} */
	#chokidar;
	#targets = new Set();
	#watchedFiles = new Set();
	#watchedGlobs = [];
	#ignoredGlobs = [];

	constructor(config) {
		if (!config || config.constructor.name !== "TemplateConfig") {
			throw new Error("Internal error: Missing or invalid `config` argument.");
		}
		this.templateConfig = config;
	}

	getChokidarConfig() {
		let options = Object.assign(
			{
				ignoreInitial: true,
				awaitWriteFinish: {
					stabilityThreshold: 150,
					pollInterval: 25,
				},
			},
			this.templateConfig.userConfig.chokidarConfig,
		);

		// unsupported: using your own `ignored`
		if (options.ignored) {
			delete options.ignored;
		}

		return options;
	}

	// alias for watchTargets() (backwards compat)
	add(targets = []) {
		this.watchTargets(targets);
	}

	watchTargets(targets = []) {
		const added = [];
		for (const target of targets) {
			const pattern = TemplatePath.stripLeadingDotSlash(target);
			const { path, glob } = GlobStripper.parse(pattern);
			if (glob) {
				this.#watchedGlobs.push(pattern);
			} else {
				this.#watchedFiles.add(pattern);
			}
			if (!this.#targets.has(path)) {
				this.#targets.add(path);
				if (this.#chokidar) added.push(path);
			}
		}
		if (added.length) this.#chokidar.add(added);
	}

	addIgnores(ignores) {
		for (let target of ignores) {
			this.#ignoredGlobs.push(target);
		}
	}

	#isDirectory(path) {
		return this.templateConfig.existsCache.isDirectory(path);
	}

	async start() {
		let options = this.getChokidarConfig();

		options.ignored = (filepath) => {
			// don’t ignore root (if specified)
			if (filepath === ".") {
				return false;
			}

			if (this.#ignoredGlobs.length > 0 && isGlobMatch(filepath, this.#ignoredGlobs)) {
				debug("Ignore file (ignore globs)", filepath);
				return true;
			}

			// don’t ignore directories that are not in ignores
			if (this.#isDirectory(filepath)) {
				return false;
			}

			return !this.#watchedFiles.has(TemplatePath.stripLeadingDotSlash(filepath)) &&
				!isGlobMatch(filepath, this.#watchedGlobs);
		};

		// Chokidar counts missing paths twice towards "ready". Add them only
		// after existing files are listening, or the first edit can be lost.
		const existing = [];
		const missing = [];
		for (const path of this.#targets) {
			const group = this.templateConfig.existsCache.exists(path) ? existing : missing;
			group.push(path);
		}
		this.#chokidar = chokidar.watch(existing, options);
		if (existing.length) {
			await new Promise((resolve) => this.#chokidar.once("ready", resolve));
		}
		if (missing.length) this.#chokidar.add(missing);
	}

	getWatched() {
		return this.#chokidar.getWatched();
	}

	on(event, callback) {
		this.#chokidar.on(event, callback);
	}

	emit(event, ...args) {
		this.#chokidar.emit(event, ...args);
	}

	async close() {
		return this.#chokidar?.close();
	}
}
