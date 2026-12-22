import { relative } from "node:path";
import { expect, test } from "vitest";
import { runTypeScript } from "#test/test-utils/check-mapped-files.js";
import { getFiles, rootDir } from "#test/test-utils.js";
import { frozenSet } from "#utils/fp/set.js";

// Ask the compiler, not just tsconfig: both registration and glob expansion
// must succeed for a new template to appear in the program.
test("the strict project includes templates, Markdown, YAML and stylesheets", () => {
  const result = runTypeScript("-p", "tsconfig.strict.json", "--listFilesOnly");
  expect(result.status, result.output).toBe(0);
  const checked = frozenSet(
    result.output.split(/\r?\n/).map((file) => relative(rootDir, file)),
  );
  const sources = getFiles(
    /^src\/(?:.*\.(html|liquid|md|ya?ml)|css\/.*\.s?css)$/,
  );
  expect(sources.filter((file) => !checked.has(file))).toEqual([]);
}, 15000);
