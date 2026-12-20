import { Merge } from "@11ty/eleventy-utils";
import BaseError from "./Errors/BaseError.js";
import GlobalDependencyMap from "./GlobalDependencyMap.js";
import UserConfig from "./UserConfig.js";
import ExistsCache from "./Util/ExistsCache.js";
import { importProjectModule } from "./Util/ProjectModules.js";
import defaultConfig from "./defaultConfig.js";

export const CONFIG_FILE = "./.eleventy.js";

class ConfigError extends BaseError {}
class PluginError extends BaseError {}

export default class TemplateConfig {
	userConfig = new UserConfig();
	existsCache = new ExistsCache();
	usesGraph = new GlobalDependencyMap();
	#config;

	constructor(directories, logger) {
		this.directories = directories;
		this.userConfig.directories = directories;
		this.userConfig.logger = logger;
		this.userConfig.exists = (file) => this.existsCache.exists(file);
		this.userConfig.events.on("buildawesome#templatemodified", (file) => {
			this.existsCache.set(file, true);
		});
		this.usesGraph.setTemplateConfig(this);
	}

	async #loadSiteConfig() {
		try {
			const configure = await importProjectModule(CONFIG_FILE);
			if (typeof configure !== "function") {
				throw new TypeError("Expected a default export function in .eleventy.js");
			}
			return await configure(this.userConfig);
		} catch (error) {
			throw new ConfigError(`Error in your Eleventy config file '${CONFIG_FILE}'.`, error);
		}
	}

	async init() {
		const user = this.userConfig;
		const defaults = defaultConfig(user);
		const site = await this.#loadSiteConfig();
		if (site?.dir) this.directories.setViaConfigObject(site.dir);

		// Plugins read the finalized directories and path prefix when they register.
		const config = Merge(defaults, site);
		config.directories = this.directories.getUserspaceInstance();
		user.pathPrefix = config.pathPrefix;
		await user.events.emit("buildawesome.beforeconfig", user);
		for (const plugin of user.plugins) {
			try {
				await plugin(user);
			} catch (error) {
				throw new PluginError(`Error processing ${plugin.name || "anonymous"} plugin`, error);
			}
		}

		this.#config = Merge(config, user.getMergingConfigObject());
		this.#config.uses = this.usesGraph;
	}

	getConfig() {
		if (!this.#config) throw new Error("Configuration must be initialized before use.");
		return this.#config;
	}
}
