/**
 * Detects inline JSDoc type annotations inside function bodies.
 *
 * Type annotations like `/** @type {SomeType} *​/` inside function bodies
 * are messy and hard to read. Instead, define types in a centralized types
 * file and reference them at module level, or use proper function signatures.
 *
 * BAD (inside function):
 *   const getData = (collectionApi) => {
 *     /** @type {ProductItem[]} *​/
 *     const items = collectionApi.getFilteredByTag("products");
 *     return items;
 *   };
 *
 * GOOD (module level type definition):
 *   /** @type {(api: CollectionApi) => ProductItem[]} *​/
 *   const getData = (collectionApi) => {
 *     const items = collectionApi.getFilteredByTag("products");
 *     return items;
 *   };
 *
 * BETTER (typed function signature):
 *   /**
 *    * @param {CollectionApi} collectionApi
 *    * @returns {ProductItem[]}
 *    *​/
 *   const getData = (collectionApi) => {
 *     const items = collectionApi.getFilteredByTag("products");
 *     return items;
 *   };
 */
import { parseSync } from "oxc-parser";
import { describe, expect, test } from "vitest";
import {
  assertNoViolations,
  combineFileLists,
  expectScanResult,
  readSource,
} from "#test/code-scanner.js";
import { RUNTIME_JS_FILES, SCRIPT_JS_FILES } from "#test/test-utils.js";
import { frozenSet } from "#utils/fp/set.js";

// Pattern to match /** @type {something} */ annotations
const INLINE_TYPE_PATTERN = /\/\*\*\s*@type\s*\{([^}]+)\}\s*\*\//;
const FUNCTION_NODES = frozenSet([
  "FunctionDeclaration",
  "FunctionExpression",
  "ArrowFunctionExpression",
]);

/** Collect [start, end] spans for every block-bodied function, method, and arrow. */
const collectFunctionSpans = (node) => {
  if (!node || typeof node !== "object") return [];
  if (Array.isArray(node)) return node.flatMap(collectFunctionSpans);
  const children = Object.values(node).flatMap((value) =>
    value && typeof value === "object" ? collectFunctionSpans(value) : [],
  );
  return FUNCTION_NODES.has(node.type) && node.body?.type === "BlockStatement"
    ? [{ start: node.body.start, end: node.body.end }, ...children]
    : children;
};

/** AST-based scanner that flags @type inside functions while allowing class fields. */
const findInlineTypeAnnotations = (source) => {
  const { program, comments, errors } = parseSync("source.js", source);
  if (errors.length) {
    throw new Error(`Cannot parse source for @type scan: ${errors[0].message}`);
  }
  const spans = collectFunctionSpans(program);
  const lines = source.split(/\r\n|[\n\r\u2028\u2029]/);
  return comments.flatMap((comment) => {
    if (comment.type !== "Block") return [];
    const text = source.slice(comment.start, comment.end);
    const match = text.match(INLINE_TYPE_PATTERN);
    if (!match) return [];
    const depth = spans.filter(
      (span) => comment.start > span.start && comment.end < span.end,
    ).length;
    if (depth === 0) return [];
    const lineNumber = source
      .slice(0, comment.start)
      .split(/\r\n|[\n\r\u2028\u2029]/).length;
    return [
      {
        lineNumber,
        line: lines[lineNumber - 1].trim(),
        braceDepth: depth,
        typeName: match[1],
      },
    ];
  });
};

describe("inline-type-annotations", () => {
  describe("findInlineTypeAnnotations", () => {
    test("detects @type inside a function", () => {
      const source = `const outer = (x) => {
  /** @type {string[]} */
  const items = getItems();
  return items;
};`;
      const results = findInlineTypeAnnotations(source);
      expect(results.length).toBe(1);
      expectScanResult(results[0], {
        lineNumber: 2,
        braceDepth: 1,
        typeName: "string[]",
      });
    });

    test("allows @type at module level", () => {
      const source = `/** @type {string[]} */
const items = ["a", "b"];

const useIt = (x) => items.includes(x);`;
      const results = findInlineTypeAnnotations(source);
      expect(results.length).toBe(0);
    });

    test("allows @typedef at any level", () => {
      const source = `/** @typedef {import("types").Item} Item */

const outer = () => {
  // This is fine - just a reference, not inline annotation
  return null;
};`;
      const results = findInlineTypeAnnotations(source);
      expect(results.length).toBe(0);
    });

    test("detects @type in deeply nested function", () => {
      const source = `const outerNested = () => {
  const innerNested = () => {
    /** @type {number} */
    const deep = 42;
  };
};`;
      const results = findInlineTypeAnnotations(source);
      expect(results.length).toBe(1);
      expect(results[0].braceDepth).toBe(2);
    });

    test("detects inline cast syntax", () => {
      const source = `const fn = () => {
  const items = /** @type {Item[]} */ (api.getItems());
};`;
      const results = findInlineTypeAnnotations(source);
      expect(results.length).toBe(1);
    });

    test("detects @type in reduce accumulator", () => {
      const source = `const fn = () => {
  return items.reduce((acc, item) => ({
    parts: /** @type {Part[]} */ ([]),
  }), {});
};`;
      const results = findInlineTypeAnnotations(source);
      expect(results.length).toBe(1);
    });

    test("detects @type in callback parameters", () => {
      const source = `const fn = () => {
  items.map((/** @type {Item} */ item) => item.name);
};`;
      const results = findInlineTypeAnnotations(source);
      expect(results.length).toBe(1);
    });

    test("handles braces in strings correctly", () => {
      const source = `const fn = () => {
  const str = "/** @type {Fake} */";
  return str;
};`;
      const results = findInlineTypeAnnotations(source);
      expect(results.length).toBe(0);
    });

    test("detects multiple violations in one file", () => {
      const source = `const first = () => {
  /** @type {A} */
  const a = getA();
};
const second = () => {
  /** @type {B} */
  const b = getB();
};`;
      const results = findInlineTypeAnnotations(source);
      expect(results.length).toBe(2);
    });

    test("allows @type on class fields while flagging @type in methods", () => {
      const source = `class Example {
  /** @type {string | undefined} */
  label;

  render() {
    /** @type {number} */
    const count = 1;
    return count;
  }
}`;
      const results = findInlineTypeAnnotations(source);
      expect(results).toHaveLength(1);
      expectScanResult(results[0], {
        lineNumber: 6,
        braceDepth: 1,
        typeName: "number",
      });
    });

    test("ignores @type in regular comment blocks", () => {
      const source = `const fn = () => {
  // Example: /** @type {Item} */
  return 42;
};`;
      const results = findInlineTypeAnnotations(source);
      expect(results.length).toBe(0);
    });
  });

  test("No inline @type annotations inside functions in source files", () => {
    const violations = combineFileLists([
      RUNTIME_JS_FILES(),
      SCRIPT_JS_FILES(),
    ]).flatMap((file) =>
      findInlineTypeAnnotations(readSource(file)).map((v) => ({
        file,
        line: v.lineNumber,
        code: v.line,
        reason: `Inline @type {${v.typeName}} at depth ${v.braceDepth} - move to types file or use function signature`,
      })),
    );

    assertNoViolations(violations, {
      singular: "inline type annotation",
      fixHint:
        "Move type to a .d.ts file, use @param/@returns in function JSDoc, or annotate at module level",
    });
    // Scanning every source file can exceed the runner's 1500ms default
    // under a fully parallel suite, so this test gets its own timeout.
  }, 5000);
});
