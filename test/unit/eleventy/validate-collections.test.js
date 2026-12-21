import { describe, expect, test } from "vitest";
import { configureCollectionValidation } from "#eleventy/validate-collections.js";
import {
  createMockEleventyConfig,
  createTempFile,
  fs,
  path,
  srcDir,
  withTempDirAsync,
} from "#test/test-utils.js";

const validateTemplateCollections = (dir) => {
  const config = createMockEleventyConfig();
  configureCollectionValidation(config, dir);
  return config.eventHandlers["eleventy.before"]();
};

const checkFiles = (files) =>
  withTempDirAsync("collection-validation", async (dir) => {
    for (const [name, content] of Object.entries(files)) {
      fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
      createTempFile(dir, name, content);
    }
    await validateTemplateCollections(dir);
  });

describe("configureCollectionValidation", () => {
  test.each([
    ["pages/index.html", "collections.nonexistent", "nonexistent"],
    ["deeply/nested/dir/page.html", "collections.deep", "deep"],
    ["views/page.liquid", "collections.missing", "missing"],
    ["views/page.html", "collections['typo']", "typo"],
    ["views/page.html", 'collections["missing"]', "missing"],
  ])("reports the file, line and name for %s: %s", async (file, expression, name) => {
    await expect(
      checkFiles({ [file]: `Heading\n{{ ${expression} }}` }),
    ).rejects.toThrow(`${file}:2 → collections.${name}`);
  });

  test("reports only unresolved references across static registrations and page and layout tags", async () => {
    const result = checkFiles({
      "collections/collections.js":
        'eleventyConfig.addCollection("products", fn);',
      "team/team.json": '{ "tags": ["team"] }',
      "walks/walks.json": '{ "tags": "walks" }',
      "_layouts/article.html":
        "---\ntags: [articles, hidden]\n---\n{{ content }}",
      "story.md":
        "---\nlayout: ./article\ntags: special\neleventyExcludeFromCollections: hidden\n---",
      "views/page.html": `{{ collections.products.size }} {{ collections.all }}
{{ collections.team }} {{ collections.walks }}
{{ collections['special'] }} {{ collections.articles }}
{{ collections.size }} {{ collections.length }}
{{ collections.hidden }}`,
    });
    await expect(result).rejects.toThrow(
      new Error(
        "Unregistered collection references found:\n  - views/page.html:5 → collections.hidden\n\nRegister via addCollection() or fix the typo.",
      ),
    );
  });

  test("stays valid after a child site deletes the demo collection directories", async () => {
    await withTempDirAsync("child-site-removal", async (dir) => {
      const removable = ["news", "guide-pages", "guide-categories"];
      fs.cpSync(srcDir, dir, {
        recursive: true,
        filter: (source) => !removable.includes(path.relative(srcDir, source)),
      });
      await validateTemplateCollections(dir);
    });
  });
});
