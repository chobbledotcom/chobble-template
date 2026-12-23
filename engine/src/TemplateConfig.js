import { BuildError } from "./Errors.js";
import { configureUrls } from "./Filters/Url.js";
import { outputLocations } from "./TemplatePermalink.js";
import UserConfig from "./UserConfig.js";
import ProjectDirectories from "./Util/ProjectDirectories.js";
import { importProjectModule } from "./Util/ProjectModules.js";

export const CONFIG_FILE = "./.eleventy.js";

/**
 * @typedef {{
 *   name: string,
 *   compile(source: string, path: string): Promise<string>,
 *   cssOnly?(file: string): boolean,
 *   inputPath?: string,
 *   outputPath?: string | false,
 *   url?: string | false,
 * }} RuntimeStylesheet
 * @typedef {UserConfig} RuntimeConfig
 */

/**
 * @param {{ input?: string, output?: string }} options
 * @param {import("./Util/ConsoleLogger.js").default} logger
 * @returns {Promise<RuntimeConfig>}
 */
export async function loadConfig(options, logger) {
  const config = new UserConfig(new ProjectDirectories(options), logger);
  try {
    const configure = await importProjectModule(CONFIG_FILE);
    if (typeof configure !== "function") {
      throw new TypeError("Expected a default export function in .eleventy.js");
    }
    const site = await configure(config);
    if (site?.dir) config.directories.apply(site.dir);
    if (site?.pathPrefix !== undefined) config.pathPrefix = site.pathPrefix;
  } catch (error) {
    throw new BuildError(
      `Error in your Eleventy config file '${CONFIG_FILE}'.`,
      error,
    );
  }

  Object.freeze(config.directories);
  if (config.stylesheet) {
    const { name } = config.stylesheet;
    const { input, output } = config.directories;
    config.stylesheet = {
      ...config.stylesheet,
      inputPath: `${input}${name}.scss`,
      ...outputLocations(`${name}.css`, output),
    };
  }
  // Use the final prefix and rewrite URLs after site transforms generate images and links.
  configureUrls(config);
  return config;
}
