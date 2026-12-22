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

export const checkMappedFiles = (files, compilerOptions, assets = {}) =>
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
    for (const [file, content] of Object.entries({ ...assets, ...files })) {
      mkdirSync(join(dir, dirname(file)), { recursive: true });
      createTempFile(dir, file, content);
    }
    return runTypeScript("-p", project);
  });
