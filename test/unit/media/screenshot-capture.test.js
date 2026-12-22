import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import {
  screenshot,
  screenshotAllViewports,
  screenshotMultiple,
} from "#media/screenshot.js";
import { withTempDirAsync } from "#test/test-utils.js";

const page = {
  goto: vi.fn(() => Promise.resolve()),
  waitForTimeout: vi.fn(() => Promise.resolve()),
  screenshot: vi.fn(() => Promise.resolve()),
  close: vi.fn(),
};
const browser = {
  newPage: vi.fn(() => Promise.resolve(page)),
  close: vi.fn(() => Promise.resolve()),
};
const launchMock = vi.fn(() => Promise.resolve(browser));

vi.mock("playwright", () => ({
  chromium: { launch: launchMock },
}));

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv("CHROME_PATH", process.execPath);
});
afterEach(() => vi.unstubAllEnvs());

describe("screenshot", () => {
  test("navigates and captures with the requested viewport", async () => {
    await withTempDirAsync("screenshot-capture", async (dir) => {
      const result = await screenshot("/about/", {
        outputDir: dir,
        baseUrl: "http://localhost:9",
        viewport: "mobile",
        timeout: 1234,
      });

      expect(browser.newPage).toHaveBeenLastCalledWith(
        expect.objectContaining({ viewport: { width: 375, height: 667 } }),
      );
      expect(page.goto).toHaveBeenLastCalledWith("http://localhost:9/about/", {
        waitUntil: "domcontentloaded",
        timeout: 1234,
      });
      expect(page.screenshot).toHaveBeenLastCalledWith({
        path: join(dir, "about-mobile.png"),
        fullPage: false,
      });
      expect(browser.close).toHaveBeenCalled();
      expect(result).toEqual({
        success: true,
        path: join(dir, "about-mobile.png"),
        url: "http://localhost:9/about/",
        viewport: "mobile",
      });
    });
  });

  test("unknown viewports fall back to desktop, full-page captures fullPage", async () => {
    await withTempDirAsync("screenshot-fallback", async (dir) => {
      await screenshot("/", {
        outputDir: dir,
        baseUrl: "http://localhost:9",
        viewport: "nonsense",
        timeout: 1,
      });
      expect(browser.newPage).toHaveBeenLastCalledWith(
        expect.objectContaining({ viewport: { width: 1280, height: 800 } }),
      );

      await screenshot("/", {
        outputDir: dir,
        baseUrl: "http://localhost:9",
        viewport: "full-page",
        timeout: 1,
      });
      expect(page.screenshot).toHaveBeenLastCalledWith(
        expect.objectContaining({ fullPage: true }),
      );
    });
  });

  test("closes Chromium when navigation fails", async () => {
    await withTempDirAsync("screenshot-failure", async (outputDir) => {
      page.goto.mockRejectedValueOnce(new Error("navigation failed"));
      await expect(screenshot("/", { outputDir })).rejects.toThrow(
        "navigation failed",
      );
      expect(page.close).toHaveBeenCalledOnce();
      expect(browser.close).toHaveBeenCalledOnce();
    });
  });

  test("builds the output path from the page path and viewport", async () => {
    await withTempDirAsync("screenshot-op", async (dir) => {
      const result = await screenshot("/news/first/", {
        outputDir: dir,
        baseUrl: "http://localhost:9",
        viewport: "tablet",
      });

      expect(result.success).toBe(true);
      expect(result.path).toBe(join(dir, "news-first-tablet.png"));
      expect(page.goto).toHaveBeenLastCalledWith(
        "http://localhost:9/news/first/",
        expect.anything(),
      );
    });
  });
});

describe("screenshot batches", () => {
  test("identifies a failed viewport and captures the others", async () => {
    await withTempDirAsync("screenshot-all", async (outputDir) => {
      page.screenshot.mockRejectedValueOnce(new Error("write failed"));
      const { results, errors } = await screenshotAllViewports("/about/", {
        outputDir,
      });
      expect(errors).toEqual([
        { pagePath: "/about/", viewport: "mobile", error: "write failed" },
      ]);
      expect(results.map((r) => r.viewport)).toEqual([
        "tablet",
        "desktop",
        "full-page",
      ]);
      expect(launchMock).toHaveBeenCalledOnce();
      expect(page.close).toHaveBeenCalledTimes(4);
      expect(browser.close).toHaveBeenCalledOnce();
    });
  });

  test("a failed page does not close the browser on its siblings", async () => {
    await withTempDirAsync("screenshot-pages", async (outputDir) => {
      page.goto.mockRejectedValueOnce(new Error("unreachable"));
      const { results, errors } = await screenshotMultiple(["/bad/", "/ok/"], {
        outputDir,
      });
      expect(errors).toEqual([{ pagePath: "/bad/", error: "unreachable" }]);
      expect(results.map((r) => r.path)).toEqual([join(outputDir, "ok.png")]);
      expect(launchMock).toHaveBeenCalledOnce();
      expect(page.close).toHaveBeenCalledTimes(2);
      expect(browser.close).toHaveBeenCalledOnce();
    });
  });

  test("reports launch failures for every requested path", async () => {
    launchMock.mockRejectedValueOnce(new Error("cannot start"));
    const { errors } = await screenshotMultiple(["/one/", "/two/"]);
    expect(errors).toEqual([
      { pagePath: "/one/", error: "cannot start" },
      { pagePath: "/two/", error: "cannot start" },
    ]);
    expect(launchMock).toHaveBeenCalledOnce();
  });

  test("an empty list needs no browser", async () => {
    expect(await screenshotMultiple([])).toEqual({ results: [], errors: [] });
    expect(launchMock).not.toHaveBeenCalled();
  });
});
