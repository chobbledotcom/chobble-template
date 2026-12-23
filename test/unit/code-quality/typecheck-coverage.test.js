import { relative } from "node:path";
import { expect, test } from "vitest";
import { runTypeScript } from "#test/test-utils/check-mapped-files.js";
import { getFiles, rootDir } from "#test/test-utils.js";
import { frozenSet } from "#utils/fp/set.js";

// Ask the compiler, not just tsconfig: both registration and glob expansion
// must succeed for every source file (and locally owned engine/image runtime)
// to appear in its typecheck program rather than being silently skipped.
test.each([
  {
    name: "strict project includes templates, Markdown, YAML and stylesheets",
    project: "tsconfig.json",
    sources: () =>
      getFiles(/^src\/(?:.*\.(html|liquid|md|ya?ml)|css\/.*\.s?css)$/),
  },
  {
    name: "runtime project includes every engine and image source and declaration",
    project: "tsconfig.runtime.json",
    sources: () =>
      getFiles(/^(?:engine|image)\/.*(?:\.js|\.d\.ts)$/).filter(
        (file) => !file.includes("/node_modules/"),
      ),
  },
  {
    name: "public project includes every browser script under src/_lib/public",
    project: "tsconfig.public.json",
    sources: () => getFiles(/^src\/_lib\/public\/.*\.js$/),
  },
])("the $name", ({ project, sources }) => {
  const result = runTypeScript("-p", project, "--listFilesOnly");
  expect(result.status, result.output).toBe(0);
  const checked = frozenSet(
    result.output.split(/\r?\n/).map((file) => relative(rootDir, file)),
  );
  const expected = sources();
  expect(expected.length).toBeGreaterThan(0);
  expect(expected.filter((file) => !checked.has(file))).toEqual([]);
}, 15000);
