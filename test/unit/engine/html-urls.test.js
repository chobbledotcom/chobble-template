import { describe, expect, test } from "vitest";
import { rewriteUrls } from "#engine/util/html-urls.js";

const prefixUrl = (url) => (url.startsWith("/") ? `/sub${url}` : url);

describe("rewriteUrls", () => {
  test("returns unchanged HTML untouched when no URLs change", () => {
    const html = '<a href="https://example.com">Link</a><img srcset="   ">';
    expect(rewriteUrls(html, prefixUrl)).toBe(html);
  });

  test("rewrites href, ping, srcset, and imagesrcset while preserving descriptors", () => {
    const html =
      '<a href="/a" ping="/p1 /p2">x</a>' +
      '<img srcset="/small.png 400w, /tall.png 600h, /hd.png 2x">' +
      '<link imagesrcset="/hero.webp">';
    expect(rewriteUrls(html, prefixUrl)).toBe(
      '<a href="/sub/a" ping="/sub/p1 /sub/p2">x</a>' +
        '<img srcset="/sub/small.png 400w, /sub/tall.png 600h, /sub/hd.png 2x">' +
        '<link imagesrcset="/sub/hero.webp">',
    );
  });

  test("handles double-quoted, single-quoted, and unquoted attribute escaping", () => {
    const quote = (url) => `${url}'"&x`;
    expect(rewriteUrls(`<a href='/a'>1</a>`, quote)).toBe(
      `<a href='/a&#39;"&x'>1</a>`,
    );
    expect(rewriteUrls(`<a href="/a">2</a>`, quote)).toBe(
      `<a href="/a'&quot;&x">2</a>`,
    );
    expect(rewriteUrls("<a href=/a>3</a>", quote)).toBe(
      `<a href="/a'&quot;&x">3</a>`,
    );
  });

  test("rewrites meta refresh URLs regardless of attribute order", () => {
    expect(
      rewriteUrls(
        '<meta http-equiv="refresh" content="0;url=/next/">',
        prefixUrl,
      ),
    ).toBe('<meta http-equiv="refresh" content="0;url=/sub/next/">');
    expect(
      rewriteUrls(
        '<meta content="5; URL=\'/end/\'" http-equiv="REFRESH">',
        prefixUrl,
      ),
    ).toBe('<meta content="5; URL=\'/sub/end/\'" http-equiv="REFRESH">');
  });
});
