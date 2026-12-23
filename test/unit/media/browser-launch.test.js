import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { lighthouse, lighthouseMultiple } from "#media/lighthouse.js";
import { withTempDirAsync } from "#test/test-utils.js";

const executablePath = vi.fn();
const run = vi.fn();
const close = vi.fn();
const createBrowserContext = vi.fn(() => ({
  newPage: vi.fn(),
  close: vi.fn(),
}));
const launch = vi.fn(() => ({ createBrowserContext, close }));
vi.mock("playwright", () => ({ chromium: { executablePath } }));
vi.mock("puppeteer-core", () => ({ launch }));
vi.mock("lighthouse", () => ({ default: run }));

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv("CHROME_PATH", "");
  executablePath.mockReturnValue(process.execPath);
  run.mockResolvedValue({
    report: "audit report",
    lhr: { categories: { seo: { score: 0.8 } } },
  });
});
afterEach(() => vi.unstubAllEnvs());

test("audits serially in fresh contexts and continues after failure", () =>
  withTempDirAsync("audit-pages", async (outputDir) => {
    run.mockRejectedValueOnce(new Error("navigation failed"));
    const { results, errors } = await lighthouseMultiple(["/bad/", "/ok/"], {
      outputDir,
      format: "json",
      thresholds: { seo: 0.9 },
    });
    expect(errors).toEqual([{ pagePath: "/bad/", error: "navigation failed" }]);
    expect(results.map((r) => r.path)).toEqual([join(outputDir, "ok.json")]);
    expect(readFileSync(results[0].path, "utf8")).toBe("audit report");
    expect(results[0].thresholds.failures).toEqual([
      { category: "seo", actual: 80, expected: 90 },
    ]);
    expect(launch).toHaveBeenCalledOnce();
    expect(createBrowserContext).toHaveBeenCalledTimes(2);
    const [first, second] = createBrowserContext.mock.results;
    expect(first.value.close.mock.invocationCallOrder[0]).toBeLessThan(
      createBrowserContext.mock.invocationCallOrder[1],
    );
    expect(second.value.close).toHaveBeenCalledBefore(close);
    expect(close).toHaveBeenCalledOnce();
  }));

test("a single audit uses CHROME_PATH and returns only audited scores", () =>
  withTempDirAsync("audit-one", async (outputDir) => {
    vi.stubEnv("CHROME_PATH", process.execPath);
    executablePath.mockReturnValue("/missing/chromium");
    const result = await lighthouse("/", {
      outputDir,
      onlyCategories: ["seo"],
    });
    expect(result.path).toBe(join(outputDir, "home.html"));
    expect(result.scores).toEqual({ seo: 0.8 });
    expect(result.thresholds.passed).toBe(true);
    expect(close).toHaveBeenCalledOnce();
  }));

test.each([
  ["news/first/", "http://localhost:9/news/first/"],
  ["/news/first/", "http://localhost:9/news/first/"],
  ["https://example.com/x", "https://example.com/x"],
])("audits %s and writes the explicit report path", (path, url) =>
  withTempDirAsync("audit-path", async (dir) => {
    const outputPath = join(dir, "nested", "report.html");
    const result = await lighthouse(path, {
      baseUrl: "http://localhost:9",
      outputPath,
    });
    expect(result.url).toBe(url);
    expect(readFileSync(outputPath, "utf8")).toBe("audit report");
  }));

test("an absent report rejects the audit and releases the browser", () =>
  withTempDirAsync("audit-missing", async (outputDir) => {
    run.mockResolvedValueOnce(undefined);
    await expect(lighthouse("/missing/", { outputDir })).rejects.toThrow(
      "Lighthouse returned no result for http://localhost:8080/missing/",
    );
    expect(close).toHaveBeenCalledOnce();
  }));

test("a missing Chromium executable gives installation guidance", async () => {
  executablePath.mockReturnValue("/definitely/missing/chromium");
  await expect(lighthouse("/")).rejects.toThrow(
    "npx playwright install chromium",
  );
  expect(launch).not.toHaveBeenCalled();
});

test("cleans up the temporary Chromium profile on close, launch error, and SIGINT", () =>
  withTempDirAsync("audit-profile-cleanup", async (outputDir) => {
    const beforeListeners = process.listenerCount("SIGINT");
    await lighthouse("/", { outputDir });
    const [{ userDataDir, handleSIGINT, handleSIGTERM }] = launch.mock.calls[0];
    expect(handleSIGINT).toBe(false);
    expect(handleSIGTERM).toBe(false);
    expect(existsSync(userDataDir)).toBe(false);
    expect(process.listenerCount("SIGINT")).toBe(beforeListeners);

    launch.mockRejectedValueOnce(new Error("spawn failed"));
    await expect(lighthouse("/", { outputDir })).rejects.toThrow(
      "spawn failed",
    );
    expect(existsSync(launch.mock.calls[1][0].userDataDir)).toBe(false);

    const kill = vi.fn();
    launch.mockReturnValueOnce({
      createBrowserContext,
      close,
      process: () => ({ kill }),
    });
    const exitSpy = vi
      .spyOn(process, "exit")
      .mockImplementation(() => undefined);
    run.mockImplementationOnce(async () => {
      process.emit("SIGINT");
      return { report: "ok", lhr: { categories: { seo: { score: 1 } } } };
    });
    try {
      await lighthouse("/", { outputDir });
      const interruptedDir = launch.mock.calls[2][0].userDataDir;
      expect(kill).toHaveBeenCalledWith("SIGKILL");
      expect(existsSync(interruptedDir)).toBe(false);
      expect(exitSpy).toHaveBeenCalledWith(130);
    } finally {
      exitSpy.mockRestore();
    }
  }));
