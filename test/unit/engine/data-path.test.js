import { describe, expect, test } from "vitest";
import {
  dataPath,
  getData,
  isDirect,
  pathParts,
  setData,
  setPageData,
} from "#engine/data/data-path.js";

describe("pathParts, isDirect, and dataPath", () => {
  test("parses dotted paths, bracket indices, and quoted/escaped keys", () => {
    expect(pathParts("a.b.c")).toEqual(["a", "b", "c"]);
    expect(pathParts(`collections['news.uk'][0]["a\\"b"]`)).toEqual([
      "collections",
      "news.uk",
      "0",
      'a"b',
    ]);
    expect(() => pathParts("bad[")).toThrow("Invalid data path: bad[");
  });

  test("distinguishes direct literal keys from nested paths", () => {
    const record = { "a.b": 1 };
    expect(isDirect(record, "plain")).toBe(true);
    expect(isDirect(record, "a.b")).toBe(true);
    expect(isDirect(record, "x.y")).toBe(false);
    expect(isDirect(record, ["a", "b"])).toBe(false);
    expect(dataPath(record, "a.b")).toEqual(["a.b"]);
    expect(dataPath(record, "x.y")).toEqual(["x", "y"]);
    expect(dataPath(record, ["x", "y"])).toEqual(["x", "y"]);
  });
});

describe("getData, setData, and setPageData", () => {
  test("reads nested fields and returns undefined through null or primitives", () => {
    const source = { nested: { items: ["alpha", "beta"] }, empty: null };
    expect(getData(source, "nested.items[1]")).toBe("beta");
    expect(getData(source, "empty.value")).toBeUndefined();
    expect(getData(source, "nested.items[0].missing")).toBeUndefined();
  });

  test("creates object and array branches and rejects reserved keys", () => {
    const verifyBranches = (target) => {
      setData(target, "entries[0].label", "First");
      expect(target).toEqual({ entries: [{ label: "First" }] });
      setData(target, "meta.title", "Home");
      expect(getData(target, "meta.title")).toBe("Home");
    };
    verifyBranches({});
    for (const key of ["__proto__", "constructor", "prototype"]) {
      expect(() => setData({}, `${key}.polluted`, true)).toThrow(
        `Reserved data key: ${key}`,
      );
    }
  });

  test("setPageData isolates shared ancestors while keeping page live", () => {
    const sharedTags = ["news"];
    const page = { url: "/" };
    const variant = { page, tags: sharedTags, meta: { label: "old" } };
    setPageData(variant, "tags[1]", "guides");
    setPageData(variant, "meta.label", "new");
    setPageData(variant, "page.custom", "kept");
    expect(sharedTags).toEqual(["news"]);
    expect(variant.tags).toEqual(["news", "guides"]);
    expect(variant.page).toBe(page);
    expect(page.custom).toBe("kept");
  });
});
