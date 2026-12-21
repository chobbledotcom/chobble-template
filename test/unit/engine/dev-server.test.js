// @vitest-environment node

import { createHash } from "node:crypto";
import { once } from "node:events";
import { mkdirSync, symlinkSync } from "node:fs";
import { get } from "node:http";
import { join } from "node:path";
import { text } from "node:stream/consumers";
import DevServer from "@chobble/engine/dev-server";
import { describe, expect, test, vi } from "vitest";
import { createTempFile, withTempDirAsync } from "#test/test-utils.js";

const withPreview = (run) =>
  withTempDirAsync("preview", async (dir) => {
    const logger = { info: vi.fn(), error: vi.fn() };
    const server = new DevServer(dir, { pathPrefix: "/docs/", logger });
    const url = await server.serve(0);
    try {
      await run({ server, url, dir, logger });
    } finally {
      await server.close();
    }
  });

// Unlike fetch, an ordinary navigation gets the reload module.
const navigatePreview = async (url) => {
  const [response] = await once(get(url), "response");
  return text(response);
};

describe("development server", () => {
  test("injects a working module after the import map only on navigations", () =>
    withPreview(async ({ dir, url }) => {
      const html =
        '<head><script type="importmap">{}</script></head><body>Page</body>';
      createTempFile(dir, "index.html", html);
      const client = await fetch(new URL("/.11ty/reload-client.js", url));
      const hash = createHash("sha512")
        .update(await client.text())
        .digest("base64");
      const navigation = await navigatePreview(url);
      expect(navigation).toContain(
        `</script><script type="module" integrity="sha512-${hash}" src="/.11ty/reload-client.js"></script></head>`,
      );
      expect(await (await fetch(url)).text()).toBe(html);
      const dependency = await fetch(new URL("/.11ty/morphdom.js", url));
      expect(dependency.headers.get("content-type")).toMatch(/javascript/);
    }));

  test("preserves query strings when redirecting to the prefix and directory index", () =>
    withPreview(async ({ dir, url }) => {
      mkdirSync(join(dir, "post"));
      createTempFile(dir, "post/index.html", "Post");
      const root = await fetch(new URL("/?a=1", url), { redirect: "manual" });
      expect(root.headers.get("location")).toBe("/docs/?a=1");
      const post = await fetch(new URL("post?b=2", url), {
        redirect: "manual",
      });
      expect(post.status).toBe(301);
      expect(post.headers.get("location")).toBe("/docs/post/?b=2");
    }));

  test("serves a custom not-found page in place of the built-in one", () =>
    withPreview(async ({ dir, url }) => {
      const missing = new URL("lost", url);
      expect(await navigatePreview(missing)).toContain("404 Not found");
      createTempFile(dir, "404.html", "Return home");
      const response = await fetch(missing);
      expect(response.status).toBe(404);
      expect(await response.text()).toBe("Return home");
    }));

  test("reports malformed URL escapes as a bad request", () =>
    withPreview(async ({ url }) => {
      expect((await fetch(new URL("bad%xx", url))).status).toBe(400);
    }));

  test("reports the size when a media range starts past the end", () =>
    withPreview(async ({ dir, url }) => {
      createTempFile(dir, "movie.mp4", "abc");
      const response = await fetch(new URL("movie.mp4", url), {
        headers: { Range: "bytes=4-" },
      });
      expect(response.status).toBe(416);
      expect(response.headers.get("content-range")).toBe("bytes */3");
    }));

  test("logs filesystem failures but sends a generic response", () =>
    withPreview(async ({ dir, url, logger }) => {
      symlinkSync("loop", join(dir, "loop"));
      const response = await fetch(new URL("loop", url));
      expect(response.status).toBe(500);
      expect(await response.text()).toBe("Internal server error");
      expect(logger.error).toHaveBeenCalledWith(
        expect.stringMatching(/\/docs\/loop: .*ELOOP/),
      );
    }));

  test("interactive previews move off a busy port", () =>
    withPreview(async ({ dir, url, logger }) => {
      const other = new DevServer(dir, { logger });
      try {
        const second = await other.serve(Number(url.port));
        expect(second.port).not.toBe(url.port);
        expect((await fetch(second)).status).toBe(404);
      } finally {
        await other.close();
      }
    }));

  test("a connected preview receives the build event and closes with its server", () =>
    withPreview(async ({ url, server }) => {
      const socket = new WebSocket(`ws://${url.host}`);
      const [hello] = await once(socket, "message");
      expect(JSON.parse(hello.data).status).toBe("connected");
      const update = once(socket, "message");
      server.broadcast({ type: "eleventy.error", message: "Bad layout" });
      const [event] = await update;
      expect(JSON.parse(event.data)).toEqual({
        type: "eleventy.error",
        message: "Bad layout",
      });
      const closed = new Promise((resolve) =>
        socket.addEventListener("close", resolve, { once: true }),
      );
      await server.close();
      await closed;
      expect(socket.readyState).toBe(WebSocket.CLOSED);
    }));
});
