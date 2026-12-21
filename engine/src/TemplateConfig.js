import { BuildError } from "./Errors.js";
import { configureUrls } from "./Filters/Url.js";
import UserConfig from "./UserConfig.js";
import ProjectDirectories from "./Util/ProjectDirectories.js";
import { importProjectModule } from "./Util/ProjectModules.js";
import registerDefaults from "./defaultConfig.js";

export const CONFIG_FILE = "./.eleventy.js";

class ConfigError extends BuildError {}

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
	} catch (error) {
		throw new ConfigError(`Error in your Eleventy config file '${CONFIG_FILE}'.`, error);
	}

	Object.freeze(config.directories);
	// Use the final prefix and rewrite URLs after site transforms generate images and links.
	configureUrls(config);
	return config;
}
