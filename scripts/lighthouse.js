#!/usr/bin/env node

import {
  CATEGORIES,
  lighthouse,
  lighthouseMultiple,
} from "#media/lighthouse.js";
import {
  COMMON_OPTIONS_HELP,
  logErrors,
  optionsBuilder,
  runCliWhenMain,
  stringListValue,
  usageError,
} from "#scripts/cli-utils.js";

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

/** @type {import("node:util").ParseArgsConfig["options"]} */
const PARSE_OPTIONS = {
  category: { type: "string", short: "c", multiple: true },
  "output-dir": { type: "string", short: "d", default: "lighthouse-reports" },
  format: { type: "string", short: "f", default: "html" },
  threshold: { type: "string", multiple: true },
  "list-categories": { type: "boolean" },
};

const showCategories = () => {
  console.log("\nAvailable categories:");
  for (const name of CATEGORIES) {
    console.log(`  ${name}`);
  }
  process.exit(0);
};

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
 * @param {object} options
 */
const auditPages = async (input, options) => {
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
    logErrors(errors, (e) => e.pagePath) ||
    results.some((result) => !result.thresholds.passed)
  );
};

/**
 * Parse repeated cat=score threshold flags into a 0-1 score map,
 * or null when no thresholds were requested.
 * @param {string[]} thresholdArgs
 */
export const parseThresholds = (thresholdArgs) => {
  if (thresholdArgs.length === 0) return null;

  return Object.fromEntries(
    thresholdArgs.map((arg) => {
      const [category, scoreStr] = arg.split("=");
      const score = Number.parseInt(scoreStr, 10);
      if (Number.isNaN(score) || score < 0 || score > 100) {
        usageError(`Invalid threshold: ${arg}. Score must be 0-100.`, USAGE);
      }
      return [category, score / 100];
    }),
  );
};

export const buildOptions = optionsBuilder((values) => {
  const categories = stringListValue(values.category);
  return {
    onlyCategories: categories.length > 0 ? categories : null,
    format: values.format,
    thresholds: parseThresholds(stringListValue(values.threshold)),
  };
});

/** @param {{ positionals: string[], isMultiple: boolean }} parsed */
export const getInput = ({ positionals, isMultiple }) =>
  isMultiple ? positionals : positionals[0];

await runCliWhenMain(import.meta.url, PARSE_OPTIONS, USAGE, {
  selectHandler: () => auditPages,
  getInput,
  buildOptions,
  extraExitChecks: (values) => {
    if (values["list-categories"]) showCategories();
  },
});
