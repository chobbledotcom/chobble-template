import { resolve } from "node:path";
import getConfig from "#data/config.js";
import { log, error as logError } from "#utils/console.js";

/** @param {import("#lib/types").UserConfig} eleventyConfig */
export const configureScreenshots = (eleventyConfig) => {
  const config = getConfig().screenshots;
  if (!config.enabled || !config.autoCapture) return;

  const { collections, pages, limit, viewport, timeout } = config;
  const options = {
    outputDir: resolve(config.outputDir || "screenshots"),
    ...(viewport && { viewport }),
    ...(timeout && { timeout }),
  };
  const targets = { urls: pages };
  if (collections || !pages) {
    /** @param {import("#lib/types").EleventyCollectionApi} api */
    const collect = (api) => {
      const items = collections
        ? collections.flatMap((tag) => api.getFilteredByTag(tag))
        : api.getAll();
      targets.urls = items.map(({ url }) => url).filter(Boolean);
      return [];
    };
    eleventyConfig.addCollection("_screenshotPages", collect);
  }

  /** @param {{ dir: { output: string } }} event */
  const capture = async ({ dir }) => {
    const { urls } = targets;
    if (!urls?.length) return;

    const { startServer } = await import("#media/browser-utils.js");
    const { screenshotMultiple } = await import("#media/screenshot.js");
    const server = await startServer(dir.output, config.port);
    try {
      const paths = limit ? urls.slice(0, limit) : urls;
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
