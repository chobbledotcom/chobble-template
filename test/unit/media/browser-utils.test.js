// @vitest-environment node
import { get } from "node:http";
import { text } from "node:stream/consumers";
import { describe, expect, test } from "vitest";
import { startServer } from "#media/browser-utils.js";
import { createTempFile, withTempDirAsync } from "#test/test-utils.js";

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
