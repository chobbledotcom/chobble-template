import { expect, test } from "vitest";
import {
  buildRegisteredNames,
  configureCollectionValidation,
} from "#eleventy/validate-collections.js";
import { createMockEleventyConfig, srcDir } from "#test/test-utils.js";

test("all template collection references are registered", () => {
  const config = createMockEleventyConfig();
  configureCollectionValidation(config, srcDir);
  config.eventHandlers["eleventy.before"]();
});

test("registered names include expected collections", () => {
  const names = buildRegisteredNames(srcDir);
  for (const name of ["news", "pages", "all", "navigationLinks"]) {
    expect(names.has(name)).toBe(true);
  }
});
