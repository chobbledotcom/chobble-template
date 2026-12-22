// @vitest-environment node
import { existsSync } from "node:fs";
import { get } from "node:http";
import { join } from "node:path";
import { text } from "node:stream/consumers";
import { describe, expect, test, vi } from "vitest";
import { ROOT_DIR } from "#lib/paths.js";
import {
  createBatchRunner,
  createPathContext,
  getChromePath,
  getDefaultOutputDir,
  prepareOutputDir,
  startServer,
} from "#media/browser-utils.js";
import {
  createTempFile,
  withTempDir,
  withTempDirAsync,
} from "#test/test-utils.js";

describe("browser-utils path helpers", () => {
  test("prepareOutputDir creates the parent directory for a file", () => {
    withTempDir("browser-utils-prepare", (dir) => {
      const outputPath = join(dir, "nested/deeper/shot.png");

      prepareOutputDir(outputPath);

      expect(existsSync(join(dir, "nested/deeper"))).toBe(true);
    });
  });

  test("getDefaultOutputDir resolves under the repo root", () => {
    expect(getDefaultOutputDir("screenshots")).toBe(
      join(ROOT_DIR, "screenshots"),
    );
  });
});

describe("createPathContext", () => {
  const defaults = {
    outputDir: "/out",
    baseUrl: "http://localhost:9",
    outputPath: null,
  };

  test.each([
    ["news/first/", "http://localhost:9/news/first/"],
    ["/news/first/", "http://localhost:9/news/first/"],
    ["https://example.com/x", "https://example.com/x"],
  ])("resolves the browser URL for %s", (page, expected) => {
    expect(createPathContext(page, defaults, {}, () => ".png").url).toBe(
      expected,
    );
  });

  test("merges options and builds url and output path", () => {
    const context = createPathContext(
      "/news/first/",
      defaults,
      { outputDir: "/custom", viewport: "tablet" },
      (opts) => `-${opts.viewport}.png`,
    );

    expect(context.opts.outputDir).toBe("/custom");
    expect(context.outputPath).toBe("/custom/news-first-tablet.png");
  });

  test("an explicit outputPath wins over the builder", () => {
    const context = createPathContext(
      "/contact/",
      defaults,
      { outputPath: "/exact/here.png" },
      () => ".png",
    );

    expect(context.outputPath).toBe("/exact/here.png");
  });
});

describe("batch operations", () => {
  test("collects results and maps rejections to error info", async () => {
    const runBatch = createBatchRunner((path) =>
      path === "/ok/"
        ? Promise.resolve({ path })
        : Promise.reject(new Error("boom")),
    );

    const { results, errors } = await runBatch(["/ok/", "/bad/"]);

    expect(results).toEqual([{ path: "/ok/" }]);
    expect(errors).toEqual([{ pagePath: "/bad/", error: "boom" }]);
  });

  test("createBatchRunner passes shared options to every operation", async () => {
    const operation = vi.fn((path, options) =>
      Promise.resolve(`${path}@${options.viewport}`),
    );
    const runBatch = createBatchRunner(operation);

    const { results, errors } = await runBatch(["/a/", "/b/"], {
      viewport: "mobile",
    });

    expect(results).toEqual(["/a/@mobile", "/b/@mobile"]);
    expect(errors).toEqual([]);
  });
});

describe("startServer", () => {
  const withServer = (run) =>
    withTempDirAsync("browser-server", async (dir) => {
      const server = await startServer(dir, 0);
      try {
        await run(server, dir);
      } finally {
        await server.stop();
      }
    });

  test("serves the built HTML unmodified for browser automation", () =>
    withServer(async ({ baseUrl }, dir) => {
      const html = "<!doctype html><title>News</title><h1>News</h1>";
      createTempFile(dir, "news.html", html);
      // fetch sends Sec-Fetch-Mode: cors, which skips injection even in dev mode.
      const response = await new Promise((resolve, reject) => {
        get(`${baseUrl}/news`, resolve).on("error", reject);
      });
      expect(response.statusCode).toBe(200);
      expect(await text(response)).toBe(html);
    }));

  test("rejects an occupied port instead of using the other server", () =>
    withServer(async ({ port }, dir) => {
      await expect(startServer(dir, port)).rejects.toMatchObject({
        code: "EADDRINUSE",
      });
    }));

  test("serves only the requested part of a media file", () =>
    withServer(async ({ baseUrl }, dir) => {
      createTempFile(dir, "clip.mp4", "0123456789");
      const response = await fetch(`${baseUrl}/clip.mp4`, {
        headers: { Range: "bytes=2-5" },
      });
      expect(response.status).toBe(206);
      expect(response.headers.get("Content-Range")).toBe("bytes 2-5/10");
      expect(await response.text()).toBe("2345");
    }));
});

describe("getChromePath", () => {
  test("prefers the CHROME_PATH environment variable", async () => {
    vi.stubEnv("CHROME_PATH", "/custom/chrome");

    expect(await getChromePath()).toBe("/custom/chrome");
    vi.unstubAllEnvs();
  });

  test("falls back to playwright's chromium executable", async () => {
    vi.stubEnv("CHROME_PATH", "");

    const path = await getChromePath();

    expect(typeof path).toBe("string");
    expect(path.length).toBeGreaterThan(0);
    vi.unstubAllEnvs();
  }, 15_000);
});
