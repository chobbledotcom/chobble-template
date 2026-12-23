import { resolve } from "node:path";
import getConfig from "#data/config.js";
import { log, error as logError } from "#utils/console.js";

/** @param {import("#lib/types").UserConfig} eleventyConfig */
export const configureScreenshots = (eleventyConfig) => {
  const config = getConfig().screenshots;
  if (!config.enabled || !config.autoCapture) return;

  const options = {
    outputDir: resolve(config.outputDir || "screenshots"),
    ...(config.viewport && { viewport: config.viewport }),
    ...(config.timeout && { timeout: config.timeout }),
  };
  const targets = { urls: config.pages };
  if (config.collections || !config.pages) {
    /** @param {import("@chobble/engine/UserConfig").CollectionApi} api */
    const collect = (api) => {
      const items = config.collections
        ? config.collections.flatMap((tag) => api.getFilteredByTag(tag))
        : api.getAll();
      targets.urls = items.flatMap(({ url }) => (url ? [url] : []));
      return [];
    };
    eleventyConfig.addCollection("_screenshotPages", collect);
  }

  /** @param {{ dir: { output: string } }} event */
  const capture = async ({ dir }) => {
    if (!targets.urls?.length) return;
    const paths = config.limit
      ? targets.urls.slice(0, config.limit)
      : targets.urls;

    const { startServer } = await import("#media/browser-utils.js");
    const { screenshotMultiple } = await import("#media/screenshot.js");
    const server = await startServer(dir.output, config.port);
    try {
      const { results, errors } = await screenshotMultiple(paths, {
        ...options,
        baseUrl: server.baseUrl,
      });
      log(`Screenshots captured: ${results.length}`);
      if (errors.length) {
        const failures = errors.map(
          ({ pagePath, error }) => `  - ${pagePath}: ${error}`,
        );
        logError(`Screenshot errors: ${errors.length}\n${failures.join("\n")}`);
      }
    } finally {
      await server.stop();
    }
  };
  eleventyConfig.on("eleventy.after", capture);
};
