#!/usr/bin/env node

import {
  CATEGORIES,
  lighthouse,
  lighthouseMultiple,
} from "#media/lighthouse.js";
import { browserCommand, COMMON_OPTIONS_HELP } from "#scripts/cli-utils.js";
import { runIfMain } from "#scripts/lib/is-main-module.js";

const USAGE = `
Lighthouse Tool - Run Lighthouse audits on rendered pages

Usage:
  node scripts/lighthouse.js [options] <page-path>
  node scripts/lighthouse.js [options] --pages <path1> <path2> ...
  node scripts/lighthouse.js --serve <site-dir> [options] <page-path>

Options:
${COMMON_OPTIONS_HELP}
  -c, --category <name>   Category: performance, accessibility, best-practices, seo
                          Can be specified multiple times (default: all)
  -d, --output-dir <dir>  Output directory (default: lighthouse-reports/)
  -f, --format <type>     Output format: html, json, csv (default: html)
  -p, --pages             Run audits on multiple pages
  --threshold <cat=score> Minimum score threshold (e.g., performance=90)
                          Can be specified multiple times. Exit 1 if not met.
  --list-categories       List available categories

Examples:
  # Audit homepage (server must be running)
  node scripts/lighthouse.js /

  # Audit with specific category
  node scripts/lighthouse.js -c performance /

  # Audit multiple pages
  node scripts/lighthouse.js -p / /news/ /guide/

  # Start server and audit
  node scripts/lighthouse.js -s _site /

  # JSON output with thresholds
  node scripts/lighthouse.js -f json --threshold performance=90 --threshold accessibility=95 /

  # Custom output path
  node scripts/lighthouse.js -o my-report.html /
`;

/** @param {Awaited<ReturnType<typeof lighthouse>>} result */
const logAudit = (result) => {
  console.log(`\nLighthouse audit complete for ${result.url}:`);
  for (const [name, score] of Object.entries(result.scores)) {
    const value = score === null ? "N/A" : Math.round(score * 100);
    console.log(`  ${name}: ${value}`);
  }
  console.log(`Report saved: ${result.path}`);
  if (!result.thresholds.passed) {
    console.error(`\nThreshold failures for ${result.url}:`);
    for (const f of result.thresholds.failures) {
      console.error(`  ${f.category}: ${f.actual} < ${f.expected}`);
    }
  }
};

/**
 * @param {string | string[]} input
 * @param {import("#scripts/cli-utils.js").CommonRunOptions & { onlyCategories: string[] | undefined, format: string, thresholds: Record<string, number> | undefined }} options
 * @param {import("#scripts/cli-utils.js").BrowserCliHelpers["logErrors"]} logErrors
 */
const auditPages = async (input, options, logErrors) => {
  if (!Array.isArray(input)) {
    const result = await lighthouse(input, options);
    logAudit(result);
    return !result.thresholds.passed;
  }
  console.log(`\nRunning Lighthouse on ${input.length} pages...`);
  const { results, errors } = await lighthouseMultiple(input, options);
  console.log(`\nCompleted: ${results.length} audits`);
  for (const result of results) logAudit(result);
  return (
    logErrors(errors) || results.some((result) => !result.thresholds.passed)
  );
};

export const lighthouseMain = browserCommand(
  {
    usage: USAGE,
    directory: "lighthouse-reports",
    list: "categories",
    items: () => CATEGORIES,
    options: {
      category: { type: "string", short: "c", multiple: true },
      format: { type: "string", short: "f", default: "html" },
      threshold: { type: "string", multiple: true },
    },
  },
  async (parsed, cli) => {
    const thresholds = parsed.values.threshold?.map((arg) => {
      const [category, value] = arg.split("=");
      const score = Number.parseInt(value, 10);
      if (Number.isNaN(score) || score < 0 || score > 100) {
        cli.usageError(
          `Invalid threshold: ${arg}. Score must be 0-100.`,
          USAGE,
        );
      }
      return [category, score / 100];
    });
    const options = {
      onlyCategories: parsed.values.category,
      format: parsed.values.format,
      thresholds: thresholds && Object.fromEntries(thresholds),
    };
    await cli.runCli(parsed, options, (input, runOptions) =>
      auditPages(input, runOptions, cli.logErrors),
    );
  },
);

await runIfMain(import.meta.url, lighthouseMain);
