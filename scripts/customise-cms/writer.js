/**
 * File writer for .pages.yml
 */

import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { ROOT_DIR } from "#lib/paths.js";
import { compactYaml } from "#scripts/customise-cms/compact-yaml.js";
import { generatePagesYaml } from "#scripts/customise-cms/generator.js";

/**
 * Generate and compact YAML from config
 * @param {import('./config.js').CmsConfig} config - CMS configuration
 * @returns {string} Compacted YAML string
 */
export const generateCompactYaml = (config) =>
  compactYaml(generatePagesYaml(config));

/**
 * Write the PagesCMS schema, which TypeScript reads directly.
 * @param {import('./config.js').CmsConfig} config
 * @param {string} [outputPath]
 */
export const writePagesYaml = (
  config,
  outputPath = join(ROOT_DIR, ".pages.yml"),
) => writeFile(outputPath, generateCompactYaml(config), "utf-8");

/**
 * Run an async main function with standard error handling
 * @param {() => Promise<void>} mainFn - Async function to run
 * @returns {void}
 */
export const runWithErrorHandling = (mainFn) => {
  mainFn().catch((error) => {
    console.error("Error:", error.message);
    process.exit(1);
  });
};
