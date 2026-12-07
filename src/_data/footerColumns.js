import getConfig from "#data/config.js";

// Read from the merged config so Eleventy's dataDeepMerge across config.json
// and config.js never duplicates object array entries.
export default getConfig().footer_columns;
