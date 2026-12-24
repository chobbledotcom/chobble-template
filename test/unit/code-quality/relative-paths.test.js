import { describe, expect, test } from "vitest";
import { ALLOWED_PROCESS_CWD } from "#test/code-quality/code-quality-exceptions.js";
import {
  assertNoViolations,
  createCodeChecker,
  expectNoStaleExceptions,
} from "#test/code-scanner.js";
import {
  ALL_JS_FILES,
  ENGINE_JS_FILES,
  IMAGE_JS_FILES,
  TEST_FILES,
} from "#test/test-utils.js";

const THIS_FILE = "test/unit/code-quality/relative-paths.test.js";
const IMPORT_PATH_REGEX = /from\s+["']([^"']+)["']/;

// _data/*.js files legitimately use relative imports for sibling JSON files
// This is required for test isolation - test sites copy these files and need
// JSON imports to resolve relative to the copied location, not via path aliases
const DATA_JS_FILES = ["src/_data/config.js", "src/_data/site.js"];

describe("relative-paths", () => {
  // Factory for import-style code checkers with common configuration
  const importCheckerConfig = (patterns) => ({
    patterns,
    skipPatterns: [],
    extractData: (line) => {
      const pathMatch = line.match(IMPORT_PATH_REGEX);
      return { importPath: pathMatch ? pathMatch[1] : "unknown" };
    },
    files: [...ALL_JS_FILES(), ...ENGINE_JS_FILES(), ...IMAGE_JS_FILES()],
    excludeFiles: [THIS_FILE, ...DATA_JS_FILES],
  });

  // Create checkers inside describe block to ensure imports are resolved
  const { find: findRelativeImports, analyze: analyzeRelativeImports } =
    createCodeChecker(importCheckerConfig(/from\s+["'](\.\.[/"']|\.\/)/));

  const { find: findRelativePathJoins, analyze: analyzeRelativePathJoins } =
    createCodeChecker({
      patterns: /(?:path\.)?(join|resolve)\s*\([^)]*["']\.\.["'/]/,
      // skipPatterns defaults to COMMENT_LINE_PATTERNS
      files: [...ALL_JS_FILES(), ...ENGINE_JS_FILES(), ...IMAGE_JS_FILES()],
      excludeFiles: [THIS_FILE, "src/_lib/paths.js"],
    });

  const { find: findGeneralAliases, analyze: analyzeGeneralAliases } =
    createCodeChecker(importCheckerConfig(/from\s+["']#src\//));

  const { analyze: analyzeProcessCwd } = createCodeChecker({
    patterns: /process\.cwd\(\)/,
    // skipPatterns defaults to COMMENT_LINE_PATTERNS
    files: TEST_FILES(),
    excludeFiles: [THIS_FILE, ...ALLOWED_PROCESS_CWD],
  });

  test("Correctly identifies relative imports in source code", () => {
    const source = `
import { foo } from "./utils.js";
import bar from "../lib/bar.js";
import { baz } from "#lib/baz.js";
import qux from "some-package";
    `;
    const results = findRelativeImports(source);
    expect(results.length).toBe(2);
    expect(results[0].importPath).toBe("./utils.js");
    expect(results[1].importPath).toBe("../lib/bar.js");
  });

  test("Correctly identifies overly general #src/ aliases", () => {
    const source = `
import { foo } from "#src/utils.js";
import bar from "#src/_lib/bar.js";
import { baz } from "#lib/baz.js";
import qux from "some-package";
    `;
    const results = findGeneralAliases(source);
    expect(results.length).toBe(2);
    expect(results[0].importPath).toBe("#src/utils.js");
    expect(results[1].importPath).toBe("#src/_lib/bar.js");
  });

  test("Correctly identifies path.join/resolve with '..' patterns", () => {
    const source = `
const root = path.resolve(__dirname, "..");
const logo = path.join(__dirname, "../images/logo.png");
const pages = join(__dirname, "..", "..", "pages");
const config = resolve(__dirname, "..");
const clean = path.join(__dirname, "subdir", "file.js");
const alsoClean = join(baseDir, "foo", "bar");
    `;
    const results = findRelativePathJoins(source);
    expect(results.length).toBe(4);
  });

  test("Ignores '..' patterns in comments", () => {
    const source = `
// const root = path.resolve(__dirname, "..");
/* path.join(__dirname, "..") */
const clean = path.join(__dirname, "subdir");
    `;
    const results = findRelativePathJoins(source);
    expect(results.length).toBe(0);
  });

  test("No relative imports - use path aliases (#lib/*, #test/*, etc.)", () => {
    const { violations } = analyzeRelativeImports();
    assertNoViolations(violations, {
      message: "relative imports",
      fixHint: 'use path aliases instead (e.g., "./foo.js" → "#lib/foo.js")',
    });
  });

  test("No overly general #src/ aliases - use specific aliases (#lib/*, #config/*, etc.)", () => {
    const { violations } = analyzeGeneralAliases();
    assertNoViolations(violations, {
      message: "#src/ alias usage",
      fixHint:
        'use specific aliases instead (e.g., "#src/_lib/foo.js" → "#lib/foo.js")',
    });
  });

  test("No path.join/resolve with '..' - use path utilities or absolute references", () => {
    const { violations } = analyzeRelativePathJoins();
    assertNoViolations(violations, {
      message: 'path operations with ".."',
      fixHint:
        "use path utilities from #lib/paths.js or restructure to avoid parent directory navigation",
    });
  });

  test("Test files should use rootDir from test-utils.js instead of process.cwd()", () => {
    const { violations } = analyzeProcessCwd();
    assertNoViolations(violations, {
      message: "process.cwd() usages in test files",
      fixHint:
        "import { rootDir } from '#test/test-utils.js' instead of using process.cwd()",
    });
  });

  test("ALLOWED_PROCESS_CWD entries still exist and match pattern", () => {
    expectNoStaleExceptions(
      ALLOWED_PROCESS_CWD,
      /process\.cwd\(\)/,
      "ALLOWED_PROCESS_CWD",
    );
  });
});
