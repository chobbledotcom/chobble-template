import { mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { runToolCapture } from "#scripts/lib/run-tool.js";
import { createTempFile, rootDir, withTempDir } from "#test/test-utils.js";

export const runTypeScript = (...args) =>
  runToolCapture(process.execPath, [
    join(rootDir, "node_modules/typescript/bin/tsc"),
    "--runExternalCode",
    "--pretty",
    "false",
    ...args,
  ]);

// The compiler fixtures exercise these partials' input contracts without
// needing their bodies. An explicit fixture takes precedence.
const partials = {
  "src/_includes/design-system/button.html": "",
  "src/_includes/design-system/hero-content.html": "",
  "src/_includes/form/field.html": "",
  "src/_includes/form/scoped-field.html": "",
  "src/_includes/hashtag-text.html": "",
  "src/_includes/list-item-link.html": "",
  "src/_includes/redirect-page.html": "",
};

export const checkMappedFiles = (files, compilerOptions) =>
  withTempDir("content-mapper", (dir) => {
    const sources = Object.keys(files).some((file) => file.startsWith("src/"))
      ? { ...partials, ...files }
      : files;
    const project = createTempFile(
      dir,
      "tsconfig.json",
      JSON.stringify({
        extends: "../../tsconfig.strict.json",
        compilerOptions,
        include: Object.keys(sources),
      }),
    );
    for (const [file, content] of Object.entries(sources)) {
      mkdirSync(join(dir, dirname(file)), { recursive: true });
      createTempFile(dir, file, content);
    }
    return runTypeScript("-p", project);
  });
