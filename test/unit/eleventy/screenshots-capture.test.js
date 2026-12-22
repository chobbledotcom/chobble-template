import { join } from "node:path";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { configureScreenshots } from "#eleventy/screenshots.js";
import { createMockEleventyConfig, noop, rootDir } from "#test/test-utils.js";

const getConfig = vi.fn();
const startServer = vi.fn();
const stop = vi.fn();
const screenshotMultiple = vi.fn();

vi.mock("#data/config.js", () => ({ default: () => getConfig() }));
vi.mock("#media/browser-utils.js", () => ({ startServer }));
vi.mock("#media/screenshot.js", () => ({ screenshotMultiple }));

beforeEach(() => {
  vi.clearAllMocks();
  startServer.mockResolvedValue({ baseUrl: "http://localhost:8123", stop });
  screenshotMultiple.mockResolvedValue({ results: [], errors: [] });
});
afterEach(() => vi.restoreAllMocks());

const runBuild = async (options, api) => {
  const screenshots = { enabled: true, autoCapture: true, ...options };
  getConfig.mockReturnValue({ screenshots });
  const site = createMockEleventyConfig(configureScreenshots);
  site.collections?._screenshotPages(api);
  await site.eventHandlers?.["eleventy.after"]({ dir: { output: "_site" } });
};

test.each([
  { enabled: false },
  { autoCapture: false },
])("skips page discovery and capture with %j", async (options) => {
  const getAll = vi.fn(() => [{ url: "/" }]);
  await runBuild(options, { getAll });
  expect(getAll).not.toHaveBeenCalled();
  expect(startServer).not.toHaveBeenCalled();
});

test("uses explicit paths without scanning the site", async () => {
  await runBuild({ pages: ["/news/"], outputDir: "shots" });
  expect(screenshotMultiple).toHaveBeenCalledWith(
    ["/news/"],
    expect.objectContaining({ outputDir: join(rootDir, "shots") }),
  );
});

test("captures published pages up to the limit in site order", async () => {
  await runBuild(
    { limit: 2 },
    {
      getAll: () =>
        ["/one/", false, "/two/", "/three/"].map((url) => ({ url })),
    },
  );
  expect(screenshotMultiple.mock.calls[0][0]).toEqual(["/one/", "/two/"]);
});

test("selects named collections ahead of explicit pages", async () => {
  await runBuild(
    {
      collections: ["news", "events"],
      pages: ["/ignored/"],
      port: 8123,
      outputDir: "/absolute/shots",
      viewport: "mobile",
      timeout: 1234,
    },
    { getFilteredByTag: (tag) => [{ url: `/${tag}/` }] },
  );
  expect(startServer).toHaveBeenCalledWith("_site", 8123);
  expect(screenshotMultiple).toHaveBeenCalledWith(
    ["/news/", "/events/"],
    expect.objectContaining({
      baseUrl: "http://localhost:8123",
      outputDir: "/absolute/shots",
      viewport: "mobile",
      timeout: 1234,
    }),
  );
  expect(stop).toHaveBeenCalledOnce();
});

test("does not start a server for an empty selection", async () => {
  await runBuild({ pages: [] });
  expect(startServer).not.toHaveBeenCalled();
});

test("reports the URL and reason for a failed page", async () => {
  const error = vi.spyOn(console, "error").mockImplementation(noop);
  screenshotMultiple.mockResolvedValue({
    results: [],
    errors: [{ pagePath: "/a/", error: "timeout" }],
  });
  await runBuild({ pages: ["/a/"] });
  expect(error).toHaveBeenCalledWith(expect.stringContaining("/a/: timeout"));
});

test("closes the server when the capture batch rejects", async () => {
  screenshotMultiple.mockRejectedValueOnce(new Error("capture failed"));
  await expect(runBuild({ pages: ["/"] })).rejects.toThrow("capture failed");
  expect(stop).toHaveBeenCalledOnce();
});
