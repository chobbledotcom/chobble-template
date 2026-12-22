import { describe, expect, test } from "vitest";
import { configureCollectionValidation } from "#eleventy/validate-collections.js";
import {
  createMockEleventyConfig,
  createTempFile,
  fs,
  path,
  srcDir,
  withTempDir,
} from "#test/test-utils.js";

const getHandler = (dir) => {
  const config = createMockEleventyConfig();
  configureCollectionValidation(config, dir);
  return config.eventHandlers["eleventy.before"];
};

describe("configureCollectionValidation", () => {
  test("reports every unresolved reference, even after valid ones on the same line", () => {
    withTempDir("collection-references", (dir) => {
      fs.mkdirSync(path.join(dir, "views/nested"), { recursive: true });
      createTempFile(dir, "app.js", 'config.addCollection("products", fn);');
      createTempFile(dir, "team.json", '{ "tags": ["team"] }');
      createTempFile(dir, "walks.json", '{ "tags": "walks" }');
      createTempFile(
        dir,
        "views/nested/index.html",
        `{{ collections.products.size }} {{ collections.all }}
{{ collections.team }} {{ collections["walks"] }} {{ collections['missing'] }}
{{ collections.size }} {{ collections.typo }} {{ collections["absent"] }} {{ collections.length }}`,
      );
      expect(getHandler(dir)).toThrow(
        new Error(`Unregistered collection references found:
  - views/nested/index.html:2 → collections.missing
  - views/nested/index.html:3 → collections.typo
  - views/nested/index.html:3 → collections.absent

Register via addCollection() or fix the typo.`),
      );
    });
  });

  test("rescans registrations and Liquid files on subsequent builds", () => {
    withTempDir("collection-rebuild", (dir) => {
      const validate = getHandler(dir);
      createTempFile(dir, "page.liquid", "{{ collections.posts }}");
      expect(validate).toThrow("page.liquid:1 → collections.posts");
      createTempFile(dir, "posts.js", 'export default { tags: ["posts"] };');
      createTempFile(dir, "other.liquid", "{{ collections.other }}");
      expect(validate).toThrow(
        new Error(
          "Unregistered collection references found:\n  - other.liquid:1 → collections.other\n\nRegister via addCollection() or fix the typo.",
        ),
      );
    });
  });

  test("stays valid after a child site deletes the demo collection directories", () => {
    withTempDir("child-site-removal", (tempDir) => {
      const removable = ["news", "guide-pages", "guide-categories"];
      fs.cpSync(srcDir, tempDir, {
        recursive: true,
        filter: (source) => !removable.includes(path.relative(srcDir, source)),
      });
      expect(getHandler(tempDir)).not.toThrow();
    });
  });
});
