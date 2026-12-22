import { describe, expect, test } from "vitest";
import { configureFilters } from "#eleventy/filters.js";
import { createMockEleventyConfig } from "#test/test-utils.js";

const { validatePageBodyContent, splitBlocksForColumns } =
  createMockEleventyConfig(configureFilters).filters;

describe("validatePageBodyContent", () => {
  test("passes through content from intermediate layouts", () => {
    expect(
      validatePageBodyContent("<p>Hi</p>", "news.html", "./src/news/a.md"),
    ).toBe("<p>Hi</p>");
  });

  test("returns empty string for base layout pages without body content", () => {
    expect(
      validatePageBodyContent("  \n ", "base.html", "./src/pages/a.md"),
    ).toBe("");
    expect(validatePageBodyContent("", "base", "./src/pages/a.md")).toBe("");
  });

  test("throws for base layout pages with body content", () => {
    expect(() =>
      validatePageBodyContent("stray text", "base.html", "./src/pages/a.md"),
    ).toThrow("./src/pages/a.md: uses base.html but has body content");
  });

  test("throws for the base layout alias too", () => {
    expect(() =>
      validatePageBodyContent("stray text", "base", "./src/pages/a.md"),
    ).toThrow("must express all content as blocks");
  });
});

describe("splitBlocksForColumns filter", () => {
  test("routes blocks through the tag-matched column layout", () => {
    const blocks = [{ type: "markdown" }, { type: "gallery" }];
    const layouts = { pages: { columns: [{ types: ["gallery"] }] } };

    const result = splitBlocksForColumns(blocks, ["pages"], layouts);

    expect(result.columns).toEqual([[{ type: "gallery" }]]);
    expect(result.rest).toEqual([{ type: "markdown" }]);
  });

  test("returns everything as rest when no layout matches the tags", () => {
    const blocks = [{ type: "markdown" }];

    const result = splitBlocksForColumns(blocks, ["news"], {});

    expect(result).toEqual({ before: [], columns: null, rest: blocks });
  });
});
