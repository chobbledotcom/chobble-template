/**
 * Register a filter-name → implementation map on an Eleventy config.
 *
 * Liquid awaits filter results, including promises.
 * @param {import("#lib/types").UserConfig} eleventyConfig
 * @returns {(filters: Record<string, (...args: any[]) => unknown>) => void}
 */
export const registerFilters = (eleventyConfig) => (filters) => {
  for (const [name, fn] of Object.entries(filters)) {
    eleventyConfig.addFilter(name, fn);
  }
};
