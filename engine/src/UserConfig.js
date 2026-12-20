import { DeepCopy, isPlainObject } from "@11ty/eleventy-utils";

import { createDebug } from "./Util/DebugLogUtil.js";
import EventEmitter from "./Util/AsyncEventEmitter.js";
import satisfies from "semver/functions/satisfies.js";
import pkg from "../package.json" with { type: "json" };
import BaseError from "./Errors/BaseError.js";
import { BUILTIN_EXTENSIONS } from "./ExtensionMap.js";
import BenchmarkManager from "./Benchmark/BenchmarkManager.js";
import { augmentFunction } from "./Engines/Util/ContextAugmenter.js";

const debug = createDebug("UserConfig");

class UserConfigError extends BaseError {
	// TypeScript slop
	constructor(message, originalError) {
		super(message, originalError);
	}
}

/**
 * Eleventy’s user-land Configuration API
 * @module 11ty/eleventy/UserConfig
 */
export default class UserConfig {
	/** @type {boolean} */
	#quietModeLocked = false;
	/** @type {number|undefined} */
	#uniqueId;
	/** @type {number} */
	#concurrency = 1;

	constructor() {
		this.directories = {};
		/** @type {undefined} */
		this.logger;
		/** @type {string} */
		this.pathPrefix;
		/** @type {object} */
		this.errorReporting = {};

		this.reset();
		this.#uniqueId = Math.random();
	}

	// Internally used in TemplateContent for cache keys
	_getUniqueId() {
		return this.#uniqueId;
	}

	reset() {
		debug("Resetting EleventyConfig to initial values.");

		/** @type {EventEmitter} */
		this.events = new EventEmitter();
		this.events.setMaxListeners(25); // defaults to 10

		/** @type {BenchmarkManager} */
		this.benchmarkManager = new BenchmarkManager();

		/** @type {object} */
		this.benchmarks = {
			/** @type {import('./Benchmark/BenchmarkGroup.js')} */
			config: this.benchmarkManager.get("Configuration"),
			/** @type {import('./Benchmark/BenchmarkGroup.js')} */
			aggregate: this.benchmarkManager.get("Aggregate"),
		};

		this.collections = {};

		/** @type {object} */
		this.liquid = {
			options: {},
			filters: {},
			shortcodes: {},
		};

		/** @type {object} */
		this.javascript = {
			functions: {},
		};

		/** @type {object} */
		this.passthroughCopies = {};

		/** @type {object} */
		this.layoutAliases = {};
		this.layoutResolution = true; // extension-less layout files

		/** @type {object} */
		this.transforms = {};

		this.useGitIgnore = true;

		let defaultIgnores = new Set();
		defaultIgnores.add("**/node_modules/**");
		defaultIgnores.add(".git/**"); // TODO `**/.git/**`
		this.ignores = new Set(defaultIgnores);
		this.watchIgnores = new Set(defaultIgnores);

		this.fileCompilers = new Map();
		this.additionalWatchTargets = [];
		this.watchTargetsConfigReset = new Set();
		this.serverRoutes = {};
		/** @type {object} */
		this.globalData = {};
		/** @type {object} */
		this.chokidarConfig = {};
		this.watchThrottleWaitTime = 100; //ms

		this.quietMode = false;

		this.plugins = [];

		this.useTemplateCache = true;

		/** @type {object} */
		this.libraryAmendments = {};

		/** @type {object} */
		this.errorReporting = {};

		// Before using os.availableParallelism(); see https://github.com/11ty/eleventy/issues/3596
		this.#concurrency = 1;
	}

	versionCheck(compatibleRange) {
		if (!satisfies(pkg.version, compatibleRange, { includePrerelease: true })) {
			throw new UserConfigError(`Engine v${pkg.version} does not satisfy ${compatibleRange}.`);
		}
	}

	/*
	 * Events
	 */

	// Duplicate event bindings are avoided with the `reset` method above.
	// A new EventEmitter instance is created when the config is reset.
	on(eventName, callback) {
		return this.events.on(eventName, callback);
	}

	once(eventName, callback) {
		return this.events.once(eventName, callback);
	}

	emit(eventName, ...args) {
		return this.events.emit(eventName, ...args);
	}

	setEventEmitterMode(mode) {
		this.events.setHandlerMode(mode);
	}

	getFilter(name) {
		return this.liquid.filters[name] || this.javascript.functions[name];
	}

	#add(target, name, callback, { description, functionName }) {
		if (typeof callback !== "function") {
			throw new Error(`Invalid definition for "${name}" ${description}.`);
		}
		if (target[name]) {
			debug(`Overwriting ${description} "%o" via %o`, name, functionName);
		}
		target[name] = this.#decorateCallback(`"${name}" ${description}`, callback);
	}

	#decorateCallback(type, callback) {
		return this.benchmarks.config.add(type, callback);
	}

	/*
	 * Filters
	 */

	addFilter(name, callback) {
		this.#add(this.liquid.filters, name, callback, {
			description: "Filter",
			functionName: "addFilter",
		});
		this.addJavaScriptFunction(name, callback);
	}

	addAsyncFilter(name, callback) {
		this.addFilter(name, callback);
	}

	/*
	 * Shortcodes
	 */

	addShortcode(name, callback) {
		this.#add(this.liquid.shortcodes, name, callback, {
			description: "Shortcode",
			functionName: "addShortcode",
		});
		this.addJavaScriptFunction(name, callback);
	}

	addAsyncShortcode(name, callback) {
		this.addShortcode(name, callback);
	}

	// Filters and shortcodes are also available to computed data and permalinks.
	addJavaScriptFunction(name, callback) {
		this.#add(this.javascript.functions, name, callback, {
			description: "JavaScript Function",
			functionName: "addJavaScriptFunction",
		});
	}

	// Run plugins in registration order once the project's path prefix is known.
	addPlugin(plugin) {
		if (typeof plugin !== "function") {
			throw new UserConfigError("addPlugin expects a function.");
		}
		this.plugins.push(plugin);
	}

	// A string preserves input-relative paths; a mapping supplies an output path.
	addPassthroughCopy(source, options) {
		if (options !== undefined) {
			throw new UserConfigError("addPassthroughCopy no longer accepts recursive-copy options.");
		}
		if (typeof source === "string") {
			this.passthroughCopies[source] = true;
		} else {
			for (const [input, output] of Object.entries(source)) {
				if (typeof output !== "string") {
					throw new UserConfigError(`Expected an output path for passthrough copy '${input}'.`);
				}
				this.passthroughCopies[input] = output;
			}
		}
		return this;
	}

	amendLibrary(engineName, callback) {
		let name = engineName.toLowerCase();
		if (!this.libraryAmendments[name]) {
			this.libraryAmendments[name] = [];
		}

		this.libraryAmendments[name].push(callback);
	}

	setLiquidOptions(options) {
		this.liquid.options = options;
	}

	setUseGitIgnore(enabled) {
		this.useGitIgnore = !!enabled;
	}

	addWatchTarget(additionalWatchTargets, options = {}) {
		// Reset the config when the target path changes
		if (options.resetConfig) {
			this.watchTargetsConfigReset.add(additionalWatchTargets);
		}

		this.additionalWatchTargets.push(additionalWatchTargets);
	}

	// The image plugin registers its on-demand image handler through this API.
	setServerOptions(options) {
		if (!isPlainObject(options.onRequest) || Object.keys(options).length !== 1) {
			throw new UserConfigError("setServerOptions only accepts an onRequest route map.");
		}
		Object.assign(this.serverRoutes, options.onRequest);
	}

	setChokidarConfig(options = {}) {
		this.chokidarConfig = options;
	}

	setWatchThrottleWaitTime(time = 0) {
		this.watchThrottleWaitTime = time;
	}

	/* Internal method for CLI --quiet */
	_setQuietModeOverride(quietMode) {
		this.setQuietMode(quietMode);
		this.#quietModeLocked = true;
	}

	setQuietMode(quietMode) {
		if (this.#quietModeLocked) {
			debug(
				"Attempt to `setQuietMode(%o)` ignored, --quiet command line argument override in place.",
				!!quietMode,
			);
			// override via CLI takes precedence
			return;
		}

		this.quietMode = !!quietMode;
	}

	addExtension(extension, compiler) {
		if (typeof extension !== "string" || !/^[a-z0-9]+$/.test(extension) || typeof compiler?.compile !== "function") {
			throw new UserConfigError("addExtension expects a file extension and a compiler.");
		}
		if (BUILTIN_EXTENSIONS.includes(extension) || this.fileCompilers.has(extension)) {
			throw new UserConfigError(`Duplicate template extension: ${extension}`);
		}
		this.fileCompilers.set(extension, compiler);
	}

	setUseTemplateCache(bypass) {
		this.useTemplateCache = !!bypass;
	}

	addGlobalData(name, data) {
		if (this.globalData[name]) {
			if (isPlainObject(this.globalData[name]) && isPlainObject(data)) {
				DeepCopy(this.globalData[name], data);
			} else {
				debug("Warning: overwriting a previous value set with addGlobalData(%o)", name);
				this.globalData[name] = data;
			}
		} else {
			this.globalData[name] = data;
		}
		return this;
	}

	addTransform(name, callback) {
		this.transforms[name] = this.#decorateCallback(`"${name}" Transform`, callback);
	}

	addLayoutAlias(from, to) {
		this.layoutAliases[from] = to;
	}

	setLayoutResolution(resolution) {
		this.layoutResolution = !!resolution;
	}

	// compat
	enableLayoutResolution() {
		this.layoutResolution = true;
	}

	configureErrorReporting(options = {}) {
		// allowMissingExtensions: true
		Object.assign(this.errorReporting, options);
	}

	/*
	 * Collections
	 */

	// get config defined collections
	getCollections() {
		return this.collections;
	}

	addCollection(name, callback) {
		if (this.collections[name]) {
			throw new UserConfigError(
				`config.addCollection(${name}) already exists. Try a different name for your collection.`,
			);
		}

		this.collections[name] = callback;
	}

	augmentFunctionContext(fn, options) {
		let t = typeof fn;
		if (t !== "function") {
			throw new UserConfigError(
				"Invalid type passed to `augmentFunctionContext`—function was expected and received: " + t,
			);
		}

		return augmentFunction(fn, options);
	}

	setConcurrency(number) {
		if (typeof number !== "number") {
			throw new UserConfigError("Argument passed to `setConcurrency` must be a number.");
		}

		this.#concurrency = number;
	}

	getConcurrency() {
		return this.#concurrency;
	}

	getMergingConfigObject() {
		return {
			transforms: this.transforms,
			globalData: this.globalData,
			layoutAliases: this.layoutAliases,
			layoutResolution: this.layoutResolution,
			passthroughCopies: this.passthroughCopies,

			// Liquid
			liquidOptions: this.liquid.options,
			liquidFilters: this.liquid.filters,
			liquidShortcodes: this.liquid.shortcodes,

			javascriptFunctions: this.javascript.functions,

			useGitIgnore: this.useGitIgnore,
			ignores: this.ignores,
			watchIgnores: this.watchIgnores,
			additionalWatchTargets: this.additionalWatchTargets,
			watchTargetsConfigReset: this.watchTargetsConfigReset,
			serverRoutes: this.serverRoutes,
			chokidarConfig: this.chokidarConfig,
			watchThrottleWaitTime: this.watchThrottleWaitTime,
			fileCompilers: this.fileCompilers,
			quietMode: this.quietMode,
			events: this.events,
			benchmarkManager: this.benchmarkManager,
			useTemplateCache: this.useTemplateCache,
			libraryAmendments: this.libraryAmendments,
			errorReporting: this.errorReporting,
		};
	}
}
