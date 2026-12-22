import { mkdirSync, renameSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "vitest";
import { runTypeScript } from "#test/test-utils/check-mapped-files.js";
import { createTempFile, withTempDir } from "#test/test-utils.js";

// Reuse the compiler's incremental state without relying on watch event timing.
test("renaming an empty partial updates both include checks in an unchanged caller", () => {
  withTempDir("liquid-inventory", (dir) => {
    const project = createTempFile(
      dir,
      "tsconfig.json",
      JSON.stringify({
        extends: "../../tsconfig.strict.json",
        compilerOptions: { checkJs: false, incremental: true },
        include: ["src/**/*.html", "src/**/*.liquid"],
      }),
    );
    mkdirSync(join(dir, "src/_includes/cards"), { recursive: true });
    const original = createTempFile(dir, "src/_includes/cards/old.html", "");
    createTempFile(
      dir,
      "src/page.html",
      `{% include "cards/old.html" %}\n{% include "cards/new.liquid" %}`,
    );
    const compileInventory = () =>
      runTypeScript("-p", project).output.trim().split(/\r?\n/);
    expect(compileInventory()).toEqual([
      expect.stringMatching(/page\.html\(2,.*cards\/new\.liquid/),
    ]);
    renameSync(original, join(dir, "src/_includes/cards/new.liquid"));
    expect(compileInventory()).toEqual([
      expect.stringMatching(/page\.html\(1,.*cards\/old\.html/),
    ]);
  });
}, 15000);
