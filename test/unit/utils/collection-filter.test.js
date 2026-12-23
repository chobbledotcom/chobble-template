import { describe, expect, test } from "vitest";
import { filterItems } from "#utils/collection-filter.js";

const makeItems = (...urls) =>
  urls.map((url) => ({ url, data: { title: `Page ${url}` } }));

const filterByTitle = (items, includes) =>
  filterItems(items, { property: "data.title", includes });

describe("filterItems", () => {
  test("returns all items when filterConfig is falsy", () => {
    const items = makeItems("/a/", "/b/");
    expect(filterItems(items, null)).toEqual(items);
    expect(filterItems(items, undefined)).toEqual(items);
  });

  test("filters by url includes", () => {
    const items = makeItems(
      "/products/shoes/",
      "/products/hats/",
      "/news/update/",
    );
    const result = filterItems(items, {
      property: "url",
      includes: "/products/",
    });
    expect(result).toHaveLength(2);
    expect(result[0].url).toBe("/products/shoes/");
    expect(result[1].url).toBe("/products/hats/");
  });

  test("filters by url equals", () => {
    const items = makeItems("/about/", "/about/team/");
    const result = filterItems(items, {
      property: "url",
      equals: "/about/",
    });
    expect(result).toHaveLength(1);
    expect(result[0].url).toBe("/about/");
  });

  test("filters by nested property using dot notation", () => {
    const items = [
      { url: "/a/", data: { title: "Hello World" } },
      { url: "/b/", data: { title: "Goodbye" } },
    ];
    const result = filterByTitle(items, "Hello");
    expect(result).toHaveLength(1);
    expect(result[0].url).toBe("/a/");
  });

  test("excludes items where property is undefined", () => {
    const items = [
      { url: "/a/", data: { title: "Test" } },
      { url: "/b/", data: {} },
    ];
    const result = filterByTitle(items, "Test");
    expect(result).toHaveLength(1);
  });

  test("coerces non-string values to string for comparison", () => {
    const items = [
      { url: "/a/", data: { order: 42 } },
      { url: "/b/", data: { order: 99 } },
    ];
    const result = filterItems(items, {
      property: "data.order",
      equals: "42",
    });
    expect(result).toHaveLength(1);
    expect(result[0].data.order).toBe(42);
  });

  test("throws when property is missing", () => {
    expect(() => filterItems([], { includes: "/foo/" })).toThrow('"property"');
  });

  test("throws when no operator is provided", () => {
    expect(() => filterItems([], { property: "url" })).toThrow("operator");
  });

  test("returns empty array when no items match", () => {
    const items = makeItems("/a/", "/b/");
    const result = filterItems(items, {
      property: "url",
      includes: "/nonexistent/",
    });
    expect(result).toEqual([]);
  });

  test.each([
    {
      label: "own accessor (getter) properties like engine collection items",
      items: [
        {
          get url() {
            return "/product/alpha/";
          },
          data: { title: "Page /product/alpha/" },
        },
        {
          get url() {
            return "/about/";
          },
          data: { title: "Page /about/" },
        },
      ],
      expected: ["/product/alpha/"],
    },
    {
      label: "inherited prototype properties",
      items: [
        Object.assign(
          Object.create({
            get url() {
              return this.path;
            },
          }),
          { path: "/product/one/" },
        ),
        Object.assign(
          Object.create({
            get url() {
              return this.path;
            },
          }),
          { path: "/news/post/" },
        ),
      ],
      expected: ["/product/one/"],
    },
  ])("resolves $label", ({ items, expected }) => {
    const result = filterItems(items, {
      property: "url",
      includes: "/product/",
    });
    expect(result.map((item) => item.url)).toEqual(expected);
  });

  describe("array-valued property", () => {
    const withCats = (url, categories) => ({ url, data: { categories } });
    const filterByCategory = (items, op) =>
      filterItems(items, { property: "data.categories", ...op }).map(
        (i) => i.url,
      );

    test("equals matches exact element in array", () => {
      const items = [
        withCats("/a/", ["pocket-widgets", "widgets"]),
        withCats("/b/", ["pocket-widgets"]),
        withCats("/c/", ["doodahs"]),
      ];
      expect(filterByCategory(items, { equals: "widgets" })).toEqual(["/a/"]);
    });

    test("equals does not match substring of array element", () => {
      const items = [
        withCats("/a/", ["premium-widgets"]),
        withCats("/b/", ["widgets"]),
      ];
      expect(filterByCategory(items, { equals: "widgets" })).toEqual(["/b/"]);
    });

    test("includes matches substring of any array element", () => {
      const items = [
        withCats("/a/", ["premium-widgets"]),
        withCats("/b/", ["doodahs"]),
      ];
      expect(filterByCategory(items, { includes: "widget" })).toEqual(["/a/"]);
    });
  });
});
