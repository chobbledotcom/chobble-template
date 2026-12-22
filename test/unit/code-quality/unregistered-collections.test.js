import { test } from "vitest";
import { configureCollectionValidation } from "#eleventy/validate-collections.js";
import { createMockEleventyConfig } from "#test/test-utils.js";

test("all template collection references are registered", () => {
  const config = createMockEleventyConfig(configureCollectionValidation);
  return config.eventHandlers["eleventy.before"]();
});
