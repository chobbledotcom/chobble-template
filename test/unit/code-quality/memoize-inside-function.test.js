/**
 * Detects memoize() calls inside function bodies.
 *
 * When memoize() is called inside a function, a new memoized function is
 * created on every invocation, defeating the purpose of memoization.
 * The cache won't persist between calls to the outer function.
 *
 * BAD:
 *   const getData = (items, key) => {
 *     const buildIndex = memoize((items) => ...);  // New cache every call!
 *     return buildIndex(items).get(key);
 *   };
 *
 * GOOD:
 *   const buildIndex = memoize((items) => ...);  // Cache persists
 *   const getData = (items, key) => buildIndex(items).get(key);
 */
import { describe, expect, test } from "vitest";
import {
  assertNoViolations,
  combineFileLists,
  createBraceDepthScanner,
  isCommentLine,
  readSource,
} from "#test/code-scanner.js";
import { RUNTIME_JS_FILES, SCRIPT_JS_FILES } from "#test/test-utils.js";

// Pattern to match memoize() calls
const MEMOIZE_PATTERN = /\bmemoize\s*\(/;

/** Scanner configured to find memoize() calls inside function bodies */
const findMemoizeInsideFunction = createBraceDepthScanner({
  pattern: MEMOIZE_PATTERN,
  skipLine: isCommentLine,
});

describe("memoize-inside-function", () => {
  describe("findMemoizeInsideFunction", () => {
    test("detects memoize inside a function", () => {
      const source = `const outer = (x) => {
  const inner = memoize((y) => y * 2);
  return inner(x);
};`;
      const [match] = findMemoizeInsideFunction(source);
      expect(match).toBeDefined();
      expect(match.lineNumber).toBe(2);
      expect(match.braceDepth).toBe(1);
    });

    test("allows memoize at module level", () => {
      const source = `const cached = memoize((x) => x * 2);

const useIt = (x) => cached(x);`;
      const results = findMemoizeInsideFunction(source);
      expect(results.length).toBe(0);
    });

    test("detects memoize in deeply nested function", () => {
      const source = `const outerFn = () => {
  const innerFn = () => {
    const deepMemo = memoize((x) => x);
  };
};`;
      const results = findMemoizeInsideFunction(source);
      expect(results).toHaveLength(1);
      expect(results[0].braceDepth).toBe(2);
    });

    test("ignores memoize in comments", () => {
      const source = `const commentFn = () => {
  // Example: memoize((x) => x)
  return 42;
};`;
      const results = findMemoizeInsideFunction(source);
      expect(results.length).toBe(0);
    });

    test("handles braces in strings correctly", () => {
      const source = `const stringFn = () => {
  const str = "{ memoize( }";
  return str;
};
const good = memoize((x) => x);`;
      const results = findMemoizeInsideFunction(source);
      expect(results.length).toBe(0);
    });

    test("detects multiple violations", () => {
      const source = `const firstViolation = () => {
  const x = memoize((i) => i);
};
const secondViolation = () => {
  const y = memoize((j) => j);
};`;
      const results = findMemoizeInsideFunction(source);
      expect(results.length).toBe(2);
    });
  });

  test("No memoize() calls inside functions in source files", () => {
    const violations = combineFileLists([
      RUNTIME_JS_FILES(),
      SCRIPT_JS_FILES(),
    ]).flatMap((file) =>
      findMemoizeInsideFunction(readSource(file)).map((v) => ({
        file,
        line: v.lineNumber,
        code: v.line,
        reason: `memoize() called at brace depth ${v.braceDepth} - cache won't persist between calls`,
      })),
    );

    assertNoViolations(violations, {
      singular: "memoize() call inside function",
      fixHint:
        "Move memoized functions to module level so the cache persists across calls",
    });
    // Scanning every source file can exceed the runner's 1500ms default
    // under a fully parallel suite, so this test gets its own timeout.
  }, 5000);
});
