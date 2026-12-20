import { DeepCopy, isPlainObject } from "@11ty/eleventy-utils";
import satisfies from "semver/functions/satisfies.js";
import pkg from "../package.json" with { type: "json" };
import BaseError from "./Errors/BaseError.js";
import { BUILTIN_EXTENSIONS } from "./ExtensionMap.js";
import ExistsCache from "./Util/ExistsCache.js";

class UserConfigError extends BaseError {}
class PluginError extends BaseError {}

const defaultIgnores = ["**/node_modules/**", ".git/**"];

function register(registry, name, callback, kind) {
	if (typeof callback !== "function") {
		throw new UserConfigError(`Invalid definition for "${name}" ${kind}.`);
	}
	registry[name] = callback;
}

// A configuration reload creates a new instance, including its hooks and caches.
export default class UserConfig {
	#hooks = new Map();
	#plugins = [];
	existsCache = new ExistsCache();
	templateCache = new Map();
	usesGraph;
	pathPrefix = "/";
	keys = { layout: "layout", engineOverride: "templateEngineOverride" };
	collections = {};
	liquidOptions = {};
	liquidFilters = {};
	liquidShortcodes = {};
	javascriptFunctions = {};
	libraryAmendments = { liquid: [], md: [] };
	transforms = {};
	globalData = {};
	layoutAliases = {};
	layoutResolution = true;
	passthroughCopies = {};
	fileCompilers = new Map();
	ignores = new Set(defaultIgnores);
	watchIgnores = new Set(defaultIgnores);
	additionalWatchTargets = new Set();
	watchTargetsConfigReset = new Set();
	watchThrottleWaitTime = 100;
	chokidarConfig = {};
	serverRoutes = {};
	errorReporting = {};
	useGitIgnore = true;
	useTemplateCache = true;
	quietMode = false;
	concurrency = 1;

	constructor(directories, logger) {
		this.directories = directories;
		this.logger = logger;
	}

	versionCheck(compatibleRange) {
		if (!satisfies(pkg.version, compatibleRange, { includePrerelease: true })) {
			throw new UserConfigError(`Engine v${pkg.version} does not satisfy ${compatibleRange}.`);
		}
	}

	on(name, callback) {
		if (!this.#hooks.has(name)) this.#hooks.set(name, []);
		this.#hooks.get(name).push(callback);
	}

	async emit(name, details) {
		const hooks = this.#hooks.get(name);
		if (!hooks) return;
		// Hooks added during dispatch start with the next event.
		const count = hooks.length;
		for (let i = 0; i < count; i++) {
			const hook = hooks[i];
			await hook(details);
		}
	}

	addPlugin(plugin) {
		if (typeof plugin !== "function") throw new UserConfigError("addPlugin expects a function.");
		this.#plugins.push(plugin);
	}

	async runPlugins() {
		// A plugin can enqueue another plugin. Finish earlier registrations first.
		for (const plugin of this.#plugins) {
			try {
				await plugin(this);
			} catch (error) {
				throw new PluginError(`Error processing ${plugin.name || "anonymous"} plugin`, error);
			}
		}
		this.#plugins.length = 0;
	}

	getFilter(name) {
		return this.liquidFilters[name] ?? this.javascriptFunctions[name];
	}

	// Liquid awaits both kinds of callback. Computed data and permalinks can
	// also call filters and shortcodes as JavaScript functions.
	addFilter(name, callback) {
		register(this.liquidFilters, name, callback, "Filter");
		this.javascriptFunctions[name] = callback;
	}

	addAsyncFilter(name, callback) {
		this.addFilter(name, callback);
	}

	addShortcode(name, callback) {
		register(this.liquidShortcodes, name, callback, "Shortcode");
		this.javascriptFunctions[name] = callback;
	}

	addAsyncShortcode(name, callback) {
		this.addShortcode(name, callback);
	}

	addJavaScriptFunction(name, callback) {
		register(this.javascriptFunctions, name, callback, "JavaScript Function");
	}

	addTransform(name, callback) {
		register(this.transforms, name, callback, "Transform");
	}

	addCollection(name, callback) {
		if (Object.hasOwn(this.collections, name)) {
			throw new UserConfigError(`config.addCollection(${name}) already exists. Try a different name for your collection.`);
		}
		register(this.collections, name, callback, "Collection");
	}

	addGlobalData(name, data) {
		if (isPlainObject(this.globalData[name]) && isPlainObject(data)) {
			DeepCopy(this.globalData[name], data);
		} else {
			this.globalData[name] = data;
		}
		return this;
	}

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

	addExtension(extension, compiler) {
		if (typeof extension !== "string" || !/^[a-z0-9]+$/.test(extension) || typeof compiler?.compile !== "function") {
			throw new UserConfigError("addExtension expects a file extension and a compiler.");
		}
		if (BUILTIN_EXTENSIONS.includes(extension) || this.fileCompilers.has(extension)) {
			throw new UserConfigError(`Duplicate template extension: ${extension}`);
		}
		this.fileCompilers.set(extension, compiler);
	}

	amendLibrary(engineName, callback) {
		const amendments = this.libraryAmendments[engineName.toLowerCase()];
		if (!amendments) throw new UserConfigError(`Unsupported library: ${engineName}`);
		amendments.push(callback);
	}

	addLayoutAlias(from, to) {
		this.layoutAliases[from] = to;
	}

	addWatchTarget(target, { resetConfig } = {}) {
		this.additionalWatchTargets.add(target);
		if (resetConfig) this.watchTargetsConfigReset.add(target);
	}

	setServerOptions(options) {
		if (!isPlainObject(options.onRequest) || Object.keys(options).length !== 1) {
			throw new UserConfigError("setServerOptions only accepts an onRequest route map.");
		}
		Object.assign(this.serverRoutes, options.onRequest);
	}

	setConcurrency(number) {
		if (!Number.isSafeInteger(number) || number < 1) {
			throw new UserConfigError("Argument passed to `setConcurrency` must be a positive integer.");
		}
		this.concurrency = number;
	}

	setLiquidOptions(options) {
		this.liquidOptions = options;
	}

	setChokidarConfig(options = {}) {
		this.chokidarConfig = options;
	}

	setWatchThrottleWaitTime(time = 0) {
		this.watchThrottleWaitTime = time;
	}

	setQuietMode(enabled) {
		this.quietMode = !!enabled;
	}

	setUseGitIgnore(enabled) {
		this.useGitIgnore = !!enabled;
	}

	setUseTemplateCache(enabled) {
		this.useTemplateCache = !!enabled;
	}

	setLayoutResolution(enabled) {
		this.layoutResolution = !!enabled;
	}

	configureErrorReporting(options) {
		Object.assign(this.errorReporting, options);
	}
}
