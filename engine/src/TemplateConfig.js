import BaseError from "./Errors/BaseError.js";
import UserConfig from "./UserConfig.js";
import ProjectDirectories from "./Util/ProjectDirectories.js";
import { importProjectModule } from "./Util/ProjectModules.js";
import registerDefaults from "./defaultConfig.js";

export const CONFIG_FILE = "./.eleventy.js";

class ConfigError extends BaseError {}

export async function loadConfig(options, logger) {
	const config = new UserConfig(new ProjectDirectories(options), logger);
	registerDefaults(config);
	try {
		const configure = await importProjectModule(CONFIG_FILE);
		if (typeof configure !== "function") {
			throw new TypeError("Expected a default export function in .eleventy.js");
		}
		const site = await configure(config);
		if (site?.dir) {
			config.dir = site.dir;
			config.directories.apply(site.dir);
		}
		if (site?.pathPrefix !== undefined) config.pathPrefix = site.pathPrefix;
		if (site?.keys) Object.assign(config.keys, site.keys);
	} catch (error) {
		throw new ConfigError(`Error in your Eleventy config file '${CONFIG_FILE}'.`, error);
	}

	// Plugins see the final paths, and register into the same tables used by renderers.
	Object.freeze(config.directories);
	await config.runPlugins();
	return config;
}
