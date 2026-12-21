import { expect, test } from "vitest";
import {
  buildRegisteredNames,
  collectionSources,
  configureCollectionValidation,
} from "#eleventy/validate-collections.js";
import { createMockEleventyConfig, srcDir } from "#test/test-utils.js";

test("all template collection references are registered", async () => {
  const config = createMockEleventyConfig();
  configureCollectionValidation(config, srcDir);
  await config.eventHandlers["eleventy.before"]();
});

test("registered names include expected collections", async () => {
  const names = buildRegisteredNames(srcDir, await collectionSources(srcDir));
  for (const name of ["news", "pages", "all", "navigationLinks"]) {
    expect(names.has(name)).toBe(true);
  }
});
