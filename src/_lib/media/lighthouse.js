import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createBrowserTool } from "#media/browser-utils.js";
import { log } from "#utils/console.js";

/** @type {ReadonlyArray<readonly ["SIGINT" | "SIGTERM", number]>} */
const PROFILE_SIGNALS = [
  ["SIGINT", 130],
  ["SIGTERM", 143],
];

const LAUNCH_DEFAULTS = {
  defaultViewport: null,
  handleSIGINT: false,
  handleSIGTERM: false,
};

export const CATEGORIES = [
  "performance",
  "accessibility",
  "best-practices",
  "seo",
];

/** @param {string | undefined} format */
const reportFormat = (format) =>
  format === "json" || format === "csv" ? format : "html";

export const { single: lighthouse, multiple: lighthouseMultiple } =
  createBrowserTool(
    {
      // Cache resets and Chrome-wide traces must not overlap.
      serial: true,
      directory: "lighthouse-reports",
      defaults: {
        categories: CATEGORIES,
        format: "html",
        onlyCategories: null,
        thresholds: null,
      },
      fileEnding: (opts) => `.${reportFormat(opts.format)}`,
      launch: async (options) => {
        const userDataDir = mkdtempSync(join(tmpdir(), "chobble-lighthouse-"));
        const removeProfile = () =>
          rmSync(userDataDir, { recursive: true, force: true });
        const { launch } = await import("puppeteer-core");
        const opts = { ...options, ...LAUNCH_DEFAULTS, userDataDir };
        const [started] = await Promise.allSettled([launch(opts)]);
        if (started.status === "rejected") {
          removeProfile();
          throw started.reason;
        }
        const closeBrowser = started.value.close.bind(started.value);
        const detach = PROFILE_SIGNALS.map(([signal, code]) => {
          const abortLighthouseProfile = () => {
            started.value.process?.()?.kill("SIGKILL");
            removeProfile();
            process.exit(code);
          };
          process.once(signal, abortLighthouseProfile);
          return () => process.off(signal, abortLighthouseProfile);
        });
        started.value.close = async () => {
          for (const off of detach) off();
          try {
            await closeBrowser();
          } finally {
            removeProfile();
          }
        };
        return started.value;
      },
    },
    /**
     * @param {import("puppeteer-core").Browser} browser
     * @param {string} url
     * @param {string} outputPath
     * @param {{categories: string[], onlyCategories: string[] | null, format: string, timeout: number, thresholds: Record<string, number> | null}} opts
     */
    async (browser, url, outputPath, opts) => {
      const audit = async () => {
        const { default: run } = await import("lighthouse");
        const context = await browser.createBrowserContext();
        try {
          return await run(
            url,
            {
              output: reportFormat(opts.format),
              logLevel: "error",
              onlyCategories: opts.onlyCategories || opts.categories,
            },
            {
              extends: "lighthouse:default",
              settings: {
                maxWaitForFcp: opts.timeout,
                maxWaitForLoad: opts.timeout,
              },
            },
            await context.newPage(),
          );
        } finally {
          await context.close();
        }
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

      log(`Running Lighthouse on ${url}`);
      const result = await audit();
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
        thresholds: checkThresholds(scores, opts.thresholds),
        finalUrl: result.lhr.finalDisplayedUrl,
      };
    },
  );
