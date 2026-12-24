import { describe, expect, test } from "vitest";
import {
  assertOutputPath,
  defaultPermalink,
  outputLocations,
  writeOutputFile,
} from "#engine/template-permalink.js";
import { fs, path, withTempDir } from "#test/test-utils.js";

describe("defaultPermalink", () => {
  test("collapses index and same-name directory pages and numbers paginated routes", () => {
    expect(defaultPermalink("news", "index", undefined)).toBe(
      "news/index.html",
    );
    expect(defaultPermalink("news", "news", 0)).toBe("news/index.html");
    expect(defaultPermalink("news", "post", undefined)).toBe(
      "news/post/index.html",
    );
    expect(defaultPermalink("news", "post", 2)).toBe("news/post/2/index.html");
  });
});

describe("outputLocations", () => {
  test("supports false, trailing slashes, explicit files, and rejects invalid permalinks", () => {
    expect(outputLocations(false, "./_site/")).toEqual({
      url: false,
      outputPath: false,
    });
    expect(outputLocations("/blog/", "./_site/")).toEqual({
      url: "/blog/",
      outputPath: "./_site/blog/index.html",
    });
    expect(outputLocations("feed.xml", "./_site/")).toEqual({
      url: "/feed.xml",
      outputPath: "./_site/feed.xml",
    });
    expect(() => outputLocations("", "./_site/")).toThrow(/non-empty/);
    expect(() => outputLocations("a\0b.html", "./_site/")).toThrow(/null byte/);
    expect(() => outputLocations("../escape.html", "./_site/")).toThrow(
      /inside the output directory/,
    );
  });
});

describe("assertOutputPath and writeOutputFile", () => {
  test("rejects invalid and escaping output paths and writes valid files inside outputDir", () => {
    withTempDir("permalink-write", (root) => {
      const outputDir = path.join(root, "_site");
      const target = path.join(outputDir, "guide", "index.html");
      expect(assertOutputPath(target, outputDir, "guide.md")).toBe(target);
      expect(() => assertOutputPath("", outputDir, "guide.md")).toThrow(
        /Invalid output path/,
      );
      expect(() => assertOutputPath(outputDir, outputDir, "guide.md")).toThrow(
        /must stay inside/,
      );
      expect(() =>
        assertOutputPath(path.join(root, "escape.html"), outputDir, "guide.md"),
      ).toThrow(/must stay inside/);
      writeOutputFile(target, outputDir, "guide.md", "<h1>Hi</h1>");
      expect(fs.readFileSync(target, "utf8")).toBe("<h1>Hi</h1>");
    });
  });
});
