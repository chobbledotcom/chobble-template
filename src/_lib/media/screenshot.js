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
 * Browser.newPage gives each capture its own context, closed with the page.
 * @param {import("playwright").Browser} browser
 * @param {string} pagePath
 * @param {object} options
 */
const capturePage = async (browser, pagePath, options) => {
  const { url, outputPath, opts } = createPathContext(
    pagePath,
    DEFAULT_OPTIONS,
    options,
    ({ viewport }) => (viewport === "desktop" ? ".png" : `-${viewport}.png`),
  );
  log(`Taking screenshot of ${url} (${opts.viewport})`);
  prepareOutputDir(outputPath);
  const page = await browser.newPage({
    viewport: VIEWPORTS[opts.viewport] || VIEWPORTS.desktop,
    reducedMotion: "reduce",
  });
  try {
    await page.goto(url, {
      waitUntil: "domcontentloaded",
      timeout: opts.timeout,
    });
    // Allow JS to initialize (scroll reveals, sliders, etc.)
    await page.waitForTimeout(100);
    await page.screenshot({
      path: outputPath,
      fullPage: opts.viewport === "full-page",
    });
  } finally {
    await page.close();
  }
  log(`Screenshot saved: ${outputPath}`);
  return { success: true, path: outputPath, url, viewport: opts.viewport };
};

/** @typedef {(path: string, options: object) => ReturnType<typeof capturePage>} Capture */

/**
 * @template T
 * @param {(capture: Capture) => Promise<T>} run
 * @returns {Promise<T>}
 */
const withScreenshots = async (run) => {
  const launch = async () => {
    const { chromium } = await import("playwright");
    const executablePath = await ensureBrowserInstalled();
    return chromium.launch({ args: BROWSER_ARGS, executablePath });
  };

  const [session] = await Promise.allSettled([launch()]);
  // A single shot rejects; batch callers report the failure for each target.
  if (session.status === "rejected") {
    return run(() => Promise.reject(session.reason));
  }
  try {
    return await run(capturePage.bind(null, session.value));
  } finally {
    await session.value.close();
  }
};

/** @param {string} pagePath */
export const screenshot = (pagePath, options = {}) =>
  withScreenshots((capture) => capture(pagePath, options));

/** @param {string[]} paths */
export const screenshotMultiple = async (paths, options = {}) => {
  if (!paths.length) return { results: [], errors: [] };
  return withScreenshots((capture) =>
    createBatchRunner(capture)(paths, options),
  );
};

/**
 * @param {string} pagePath
 * @param {object} [options]
 */
export const screenshotAllViewports = (pagePath, options = {}) => {
  const viewportNames = Object.keys(VIEWPORTS);
  return withScreenshots((capture) =>
    runBatchOperations(
      viewportNames,
      (viewport) => capture(pagePath, { ...options, viewport }),
      (i, reason) => ({
        pagePath,
        viewport: viewportNames[i],
        error: reason.message,
      }),
    ),
  );
};
