/**
 * Detects || fallback patterns with common default values.
 *
 * The philosophy: throw errors instead of masking problems with fallbacks.
 * Defaults should be set early in the data chain (collections, computed data),
 * not scattered throughout filters and utilities.
 *
 * BAD:
 *   const items = getItems() || [];
 *   const title = data.title || "Untitled";
 *   const config = loadConfig() || {};
 *
 * GOOD:
 *   const items = getItems();  // Throw if undefined
 *   const { title } = data;    // Trust the type system
 *   const config = loadConfig();  // Fail fast if missing
 */
import { describe, expect, test } from "vitest";
import {
  assertNoViolations,
  combineFileLists,
  createCodeChecker,
} from "#test/code-scanner.js";
import { RUNTIME_JS_FILES, SCRIPT_JS_FILES } from "#test/test-utils.js";

const THIS_FILE = "test/unit/code-quality/or-fallbacks.test.js";

// Directories where defaults are appropriate (early in data chain)
const ALLOWED_DIRS = [
  "src/_lib/collections/", // Collection definitions - where defaults belong
  "src/_lib/public/", // Browser code - can't validate server data
  "src/_lib/build/", // Build utilities
  "src/_data/", // Computed data layer
  "src/_lib/utils/fp/", // Generic fp utilities
];

// File patterns where defaults are appropriate
const ALLOWED_FILE_PATTERNS = [
  /\.11tydata\.js$/, // Eleventy computed data files
];

// Patterns matching fallback defaults
// Matches: || [], || {}, || "", || null, || 0
const OR_FALLBACK_PATTERNS = [
  /\|\|\s*\[\]/, // || []
  /\|\|\s*\{\}/, // || {}
  /\|\|\s*""/, // || ""
  /\|\|\s*null\b/, // || null (word boundary to avoid || nullable)
  /\|\|\s*0\b/, // || 0 (word boundary to avoid || 0.5)
];

const DETAILS_EXTRACTOR = /\|\|\s*(\[\]|\{\}|""|null\b|0\b)/;

const { find, analyze } = createCodeChecker({
  patterns: OR_FALLBACK_PATTERNS,
  files: () =>
    combineFileLists([RUNTIME_JS_FILES(), SCRIPT_JS_FILES()]).filter((file) => {
      // Skip allowed directories
      if (ALLOWED_DIRS.some((dir) => file.startsWith(dir))) return false;
      // Skip allowed file patterns
      if (ALLOWED_FILE_PATTERNS.some((pattern) => pattern.test(file)))
        return false;
      return true;
    }),
  excludeFiles: [THIS_FILE],
  extractData: (line) => {
    const match = line.match(DETAILS_EXTRACTOR);
    return match ? { fallback: match[1] } : { fallback: "unknown" };
  },
});

const expectOneFallback = (source, fallback) => {
  const results = find(source);
  expect(results.length).toBe(1);
  expect(results[0].fallback).toBe(fallback);
};

describe("or-fallbacks", () => {
  describe("find", () => {
    test("detects || [] fallback", () => {
      expectOneFallback("const items = getItems() || [];", "[]");
    });

    test("detects || {} fallback", () => {
      expectOneFallback("const config = options || {};", "{}");
    });

    test('detects || "" fallback', () => {
      expectOneFallback(`const name = data.name || "";`, '""');
    });

    test("detects || null fallback", () => {
      expectOneFallback("const value = getValue() || null;", "null");
    });

    test("detects || 0 fallback", () => {
      expectOneFallback("const count = getCount() || 0;", "0");
    });

    test("ignores comments", () => {
      const source = "// const items = getItems() || [];";
      const results = find(source);
      expect(results.length).toBe(0);
    });

    test("ignores || with other values (legitimate boolean coercion)", () => {
      const source = "const enabled = config.enabled || false;";
      const results = find(source);
      expect(results.length).toBe(0);
    });

    test("ignores || with variable fallbacks", () => {
      const source = "const value = primary || fallbackValue;";
      const results = find(source);
      expect(results.length).toBe(0);
    });
  });

  test("No || fallbacks in filters/utils/config - set defaults early in data chain", () => {
    const { violations } = analyze();
    assertNoViolations(violations, {
      singular: "OR fallback pattern",
      fixHint:
        "set defaults in collections/computed data, or throw an error instead of masking the problem",
    });
  });
});
