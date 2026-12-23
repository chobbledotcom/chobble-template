import { createBrowserTool, runBatchOperations } from "#media/browser-utils.js";
import { log } from "#utils/console.js";
import { frozenObject } from "#utils/fp/object.js";

/** @type {Readonly<Record<string, { width: number, height: number }>>} */
export const VIEWPORTS = frozenObject({
  mobile: { width: 375, height: 667 },
  tablet: { width: 768, height: 1024 },
  desktop: { width: 1280, height: 800 },
  "full-page": { width: 1280, height: 4000 },
});

const {
  single: screenshot,
  multiple: screenshotMultiple,
  withBrowser: withScreenshots,
} = createBrowserTool(
  {
    directory: "screenshots",
    defaults: { viewport: "desktop" },
    fileEnding: ({ viewport }) =>
      viewport === "desktop" ? ".png" : `-${viewport}.png`,
    launch: async (options) =>
      (await import("playwright")).chromium.launch(options),
  },
  /**
   * @param {import("playwright").Browser} browser
   * @param {string} url
   * @param {string} outputPath
   * @param {{viewport: string, timeout: number}} opts
   */
  async (browser, url, outputPath, opts) => {
    log(`Taking screenshot of ${url} (${opts.viewport})`);
    // Browser.newPage gives each capture its own context, closed with the page.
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
  },
);

export { screenshot, screenshotMultiple };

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
