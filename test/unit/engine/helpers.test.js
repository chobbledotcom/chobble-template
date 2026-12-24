import { describe, expect, test, vi } from "vitest";
import { walkLayoutChain } from "#engine/template-file-slug.js";
import {
  getOrCreate,
  isExistingDir,
  isExistingFile,
} from "#engine/util/helpers.js";
import {
  normalizePathPrefix,
  resolveChildDir,
} from "#engine/util/path-normalizer.js";
import { createTempFile, path, withTempDir } from "#test/test-utils.js";

describe("getOrCreate", () => {
  const withCache = (entries, check) => check(new Map(entries));

  test("creates once and returns the cached entry on repeat lookups", () => {
    withCache([], (cache) => {
      const create = vi.fn(() => ({ id: 1 }));
      const first = getOrCreate(cache, "a", create);
      const second = getOrCreate(cache, "a", create);
      expect(second).toBe(first);
      expect(create).toHaveBeenCalledTimes(1);
    });
  });

  test("preserves falsy cached values", () => {
    withCache([["zero", 0]], (cache) => {
      const create = vi.fn(() => 99);
      expect(getOrCreate(cache, "zero", create)).toBe(0);
      expect(create).not.toHaveBeenCalled();
    });
  });
});

describe("filesystem existence helpers", () => {
  test("distinguishes existing files, directories, and missing paths", () => {
    withTempDir("engine-helpers", (dir) => {
      const file = createTempFile(dir, "sample.txt", "hello");
      const missing = path.join(dir, "missing");
      expect(isExistingDir(dir)).toBe(true);
      expect(isExistingDir(file)).toBe(false);
      expect(isExistingDir(missing)).toBe(false);
      expect(isExistingFile(file)).toBe(true);
      expect(isExistingFile(dir)).toBe(false);
      expect(isExistingFile(missing)).toBe(false);
    });
  });
});

describe("path prefix and child dir helpers", () => {
  test("normalizePathPrefix wraps prefixes with leading and trailing slashes", () => {
    expect(normalizePathPrefix()).toBe("/");
    expect(normalizePathPrefix("/")).toBe("/");
    expect(normalizePathPrefix("blog")).toBe("/blog/");
    expect(normalizePathPrefix("/docs/v2")).toBe("/docs/v2/");
  });

  test("resolveChildDir joins child paths and handles empty or missing values", () => {
    expect(resolveChildDir("./src/", "_data")).toBe("./src/_data/");
    expect(resolveChildDir("./", "")).toBe("./");
    expect(resolveChildDir("./src/", undefined)).toBe("./src/");
  });
});

describe("walkLayoutChain", () => {
  test("walks child to parent until exhausted or missing", () => {
    const table = {
      child: { id: "child.html", nextKey: "base", value: "child-val" },
      base: { id: "base.html", nextKey: "missing", value: "base-val" },
    };
    expect(walkLayoutChain("child", (key) => table[key])).toEqual([
      "child-val",
      "base-val",
    ]);
    expect(walkLayoutChain(false, () => undefined)).toEqual([]);
  });

  test("stops and invokes onCycle when a resolved layout id repeats", () => {
    const table = {
      a: { id: "a.html", nextKey: "b", value: "A" },
      b: { id: "b.html", nextKey: "a-alias", value: "B" },
      "a-alias": { id: "a.html", nextKey: "b", value: "A" },
    };
    const onCycle = vi.fn();
    expect(walkLayoutChain("a", (key) => table[key], onCycle)).toEqual([
      "A",
      "B",
    ]);
    expect(onCycle).toHaveBeenCalledWith(table["a-alias"], "a");
  });
});
