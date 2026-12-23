#!/usr/bin/env node

import {
  screenshot,
  screenshotAllViewports,
  screenshotMultiple,
  VIEWPORTS,
} from "#media/screenshot.js";
import { browserCommand, COMMON_OPTIONS_HELP } from "#scripts/cli-utils.js";
import { runIfMain } from "#scripts/lib/is-main-module.js";

const USAGE = `
Screenshot Tool - Capture screenshots of rendered pages

Usage:
  node scripts/screenshot.js [options] <page-path>
  node scripts/screenshot.js [options] --pages <path1> <path2> ...
  node scripts/screenshot.js --all-viewports <page-path>
  node scripts/screenshot.js --serve <site-dir> [options] <page-path>

Options:
${COMMON_OPTIONS_HELP}
  -v, --viewport <name>   Viewport: mobile, tablet, desktop, full-page (default: desktop)
  -d, --output-dir <dir>  Output directory (default: screenshots/)
  -p, --pages             Take screenshots of multiple pages
  -a, --all-viewports     Take screenshots in all viewports
  --list-viewports        List available viewports

Examples:
  # Screenshot homepage (server must be running)
  node scripts/screenshot.js /

  # Screenshot a specific page with mobile viewport
  node scripts/screenshot.js -v mobile /news/

  # Screenshot multiple pages
  node scripts/screenshot.js -p / /news/ /guide/

  # Screenshot in all viewports
  node scripts/screenshot.js -a /

  # Start server and take screenshot
  node scripts/screenshot.js -s _site /

  # Custom output path
  node scripts/screenshot.js -o my-screenshot.png /
`;

/**
 * @param {string | string[]} input - One path for all viewports or a list of pages
 * @param {import("#scripts/cli-utils.js").CommonRunOptions & { viewport: string }} options
 * @param {import("#scripts/cli-utils.js").BrowserCliHelpers["logErrors"]} logErrors
 */
const captureBatch = async (input, options, logErrors) => {
  const multiple = Array.isArray(input);
  const description = multiple
    ? `${input.length} pages`
    : `${input} in all viewports`;
  console.log(`\nTaking screenshots of ${description}...`);
  const { results, errors } = multiple
    ? await screenshotMultiple(input, options)
    : await screenshotAllViewports(input, options);
  console.log(`\nCompleted: ${results.length} screenshots`);
  for (const result of results) {
    console.log(`  ${multiple ? result.url : result.viewport}: ${result.path}`);
  }
  return logErrors(errors);
};

export const screenshotMain = browserCommand(
  {
    usage: USAGE,
    directory: "screenshots",
    list: "viewports",
    items: () =>
      Object.entries(VIEWPORTS).map(
        ([name, vp]) => `${name}: ${vp.width}x${vp.height}`,
      ),
    options: {
      viewport: { type: "string", short: "v", default: "desktop" },
      "all-viewports": { type: "boolean", short: "a" },
    },
  },
  async (parsed, cli) => {
    const all = parsed.values["all-viewports"];
    if (all && parsed.positionals.length > 1) {
      cli.usageError("--all-viewports takes exactly one page path", USAGE);
    }
    if (all && parsed.values.output) {
      cli.usageError("--output cannot be used with --all-viewports", USAGE);
    }
    await cli.runCli(
      parsed,
      { viewport: parsed.values.viewport },
      async (input, options) => {
        if (all) {
          return captureBatch(parsed.positionals[0], options, cli.logErrors);
        }
        if (Array.isArray(input)) {
          return captureBatch(input, options, cli.logErrors);
        }
        await screenshot(input, options);
        return false;
      },
    );
  },
);

await runIfMain(import.meta.url, screenshotMain);
