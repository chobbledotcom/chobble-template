import { describe, expect, test } from "vitest";
import { paginate, paginationOf } from "#engine/pagination.js";

describe("paginationOf", () => {
  test("returns the pagination object when present and undefined otherwise", () => {
    const config = { data: "items", size: 2 };
    expect(paginationOf({ pagination: config })).toBe(config);
    expect(paginationOf({ pagination: null })).toBeUndefined();
    expect(paginationOf({})).toBeUndefined();
  });
});

describe("paginate", () => {
  test("paginates size 1 with scalar alias and array items while copying page", () => {
    const page = { url: "/list/" };
    const variants = Array.from(
      paginate(
        {
          page,
          items: ["a", "b"],
          pagination: { data: "items", size: 1, alias: "entry.name" },
        },
        "list.md",
      ),
    );
    expect(variants).toHaveLength(2);
    expect(variants[0].pagination.items).toEqual(["a"]);
    expect(variants[0].entry).toEqual({ name: "a" });
    expect(variants[0].page).not.toBe(page);
    expect(variants[1].pagination.pageNumber).toBe(1);
  });

  test("paginates size > 1 with short final page and supports before transform", () => {
    const variants = Array.from(
      paginate(
        {
          items: [1, 2, 3],
          pagination: {
            data: "items",
            size: 2,
            before: (list) => [...list].reverse(),
          },
        },
        "nums.md",
      ),
    );
    expect(variants.map((variant) => variant.pagination.items)).toEqual([
      [3, 2],
      [1],
    ]);
    expect(variants[0].page).toEqual({});
  });

  test("rejects malformed options, non-array data, bad before return, and reserved alias", () => {
    expect(() =>
      Array.from(paginate({ pagination: { data: "x", size: 0 } }, "a.md")),
    ).toThrow(/positive integer/);
    expect(() =>
      Array.from(
        paginate(
          { items: [], pagination: { data: "items", size: 1, extra: true } },
          "a.md",
        ),
      ),
    ).toThrow(/Unsupported pagination option "extra"/);
    expect(() =>
      Array.from(
        paginate(
          { items: "nope", pagination: { data: "items", size: 1 } },
          "a.md",
        ),
      ),
    ).toThrow(/Expected an array at items/);
    expect(() =>
      Array.from(
        paginate(
          {
            items: [1],
            pagination: { data: "items", size: 1, before: () => "bad" },
          },
          "a.md",
        ),
      ),
    ).toThrow(/pagination\.before to return an array/);
    expect(() =>
      Array.from(
        paginate(
          {
            items: [1],
            pagination: { data: "items", size: 1, alias: "page.url" },
          },
          "a.md",
        ),
      ),
    ).toThrow(/reserved template data: page\.url/);
  });
});
