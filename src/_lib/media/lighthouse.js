import { writeFileSync } from "node:fs";
/* jscpd:ignore-start -- shared browser automation import block */
import {
  createBatchRunner,
  createPathContext,
  DEFAULT_BASE_URL,
  DEFAULT_TIMEOUT,
  frozenObject,
  getChromePath,
  getDefaultOutputDir,
  launchChromeHeadless,
  log,
  prepareOutputDir,
} from "#media/browser-utils.js";

/* jscpd:ignore-end */

export const CATEGORIES = [
  "performance",
  "accessibility",
  "best-practices",
  "seo",
];

const DEFAULT_OPTIONS = frozenObject({
  outputDir: getDefaultOutputDir("lighthouse-reports"),
  outputPath: null,
  baseUrl: DEFAULT_BASE_URL,
  timeout: DEFAULT_TIMEOUT,
  categories: CATEGORIES,
  format: "html",
  onlyCategories: null,
  thresholds: null,
});

/** @param {string | undefined} format */
const reportFormat = (format) =>
  format === "json" || format === "csv" ? format : "html";

/**
 * @param {string} url
 * @param {string} outputPath
 * @param {{ format?: string, onlyCategories?: string[] | null, categories?: string[], timeout?: number, thresholds?: Record<string, number> | null }} options
 */
export const runLighthouse = async (url, outputPath, options) => {
  /** @param {{ port: number }} chrome */
  const runLighthouseAudit = async (chrome) => {
    const lighthouseFn = (await import("lighthouse")).default;
    return lighthouseFn(
      url,
      {
        port: chrome.port,
        output: reportFormat(options.format),
        logLevel: "error",
        onlyCategories: options.onlyCategories || options.categories,
      },
      {
        extends: "lighthouse:default",
        settings: {
          maxWaitForFcp: options.timeout,
          maxWaitForLoad: options.timeout,
        },
      },
    );
  };

  /**
   * @param {Record<string, number | null | undefined>} scores
   * @param {Record<string, number> | null | undefined} thresholds
   */
  const checkThresholds = (scores, thresholds) => {
    if (!thresholds) return { passed: true, failures: [] };
    const failures = Object.entries(thresholds).flatMap(([cat, min]) => {
      const actual = scores[cat];
      return actual !== null && actual !== undefined && actual < min
        ? [
            {
              category: cat,
              actual: Math.round(actual * 100),
              expected: Math.round(min * 100),
            },
          ]
        : [];
    });
    return { passed: failures.length === 0, failures };
  };

  /** @param {{ port: number }} chrome */
  const auditAndReport = async (chrome) => {
    const result = await runLighthouseAudit(chrome);
    if (!result) throw new Error(`Lighthouse returned no result for ${url}`);
    writeFileSync(
      outputPath,
      Array.isArray(result.report) ? result.report.join("") : result.report,
    );
    const scores = Object.fromEntries(
      Object.entries(result.lhr.categories).map(([name, { score }]) => [
        name,
        score,
      ]),
    );
    return {
      success: true,
      path: outputPath,
      url,
      scores,
      thresholds: checkThresholds(scores, options.thresholds),
      finalUrl: result.lhr.finalDisplayedUrl,
    };
  };

  prepareOutputDir(outputPath);
  const chrome = await launchChromeHeadless(await getChromePath());

  try {
    return await auditAndReport(chrome);
  } finally {
    await chrome.kill();
  }
};

/**
 * @param {string} pagePath
 * @param {object} [options]
 */
export const lighthouse = async (pagePath, options = {}) => {
  const context = createPathContext(
    pagePath,
    DEFAULT_OPTIONS,
    options,
    (opts) => `.${reportFormat(opts.format)}`,
  );
  log(`Running Lighthouse on ${context.url}`);

  return runLighthouse(context.url, context.outputPath, context.opts);
};

export const lighthouseMultiple = createBatchRunner(lighthouse);
