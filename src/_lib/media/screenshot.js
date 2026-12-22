/* jscpd:ignore-start -- shared browser automation import block */
import {
  BROWSER_ARGS,
  createBatchRunner,
  createPathContext,
  DEFAULT_BASE_URL,
  DEFAULT_TIMEOUT,
  ensureBrowserInstalled,
  frozenObject,
  getDefaultOutputDir,
  log,
  prepareOutputDir,
  runBatchOperations,
} from "#media/browser-utils.js";

/* jscpd:ignore-end */

/** @type {Readonly<Record<string, { width: number, height: number }>>} */
export const VIEWPORTS = frozenObject({
  mobile: { width: 375, height: 667 },
  tablet: { width: 768, height: 1024 },
  desktop: { width: 1280, height: 800 },
  "full-page": { width: 1280, height: 4000 },
});

const DEFAULT_OPTIONS = frozenObject({
  viewport: "desktop",
  outputDir: getDefaultOutputDir("screenshots"),
  outputPath: null,
  baseUrl: DEFAULT_BASE_URL,
  timeout: DEFAULT_TIMEOUT,
});

/**
 * @param {string} pagePath
 * @param {object} [options]
 */
export const screenshot = async (pagePath, options = {}) => {
  const { url, outputPath, opts } = createPathContext(
    pagePath,
    DEFAULT_OPTIONS,
    options,
    {
      suffix: ({ viewport }) => (viewport === "desktop" ? "" : `-${viewport}`),
      extension: "png",
    },
  );
  const viewport = opts.viewport;
  log(`Taking screenshot of ${url} (${viewport})`);

  /** @param {import("playwright").Browser} browser */
  const capturePage = async (browser) => {
    const page = await browser.newPage({
      viewport: VIEWPORTS[viewport] || VIEWPORTS.desktop,
      deviceScaleFactor: 1,
      reducedMotion: "reduce",
    });
    await page.goto(url, {
      waitUntil: "domcontentloaded",
      timeout: opts.timeout,
    });
    // Allow JS to initialize (scroll reveals, sliders, etc.)
    await page.waitForTimeout(100);
    await page.screenshot({
      path: outputPath,
      fullPage: viewport === "full-page",
    });
  };

  const { chromium } = await import("playwright");
  const executablePath = await ensureBrowserInstalled();
  prepareOutputDir(outputPath);
  const browser = await chromium.launch({ args: BROWSER_ARGS, executablePath });
  try {
    await capturePage(browser);
  } finally {
    await browser.close();
  }
  log(`Screenshot saved: ${outputPath}`);
  return { success: true, path: outputPath, url, viewport };
};

export const screenshotMultiple = createBatchRunner(screenshot);

/**
 * @param {string} pagePath
 * @param {object} [options]
 */
export const screenshotAllViewports = (pagePath, options = {}) => {
  const viewportNames = Object.keys(VIEWPORTS);
  return runBatchOperations(
    viewportNames,
    (viewport) => screenshot(pagePath, { ...options, viewport }),
    (i, reason) => ({
      pagePath,
      viewport: viewportNames[i],
      error: reason.message,
    }),
  );
};
