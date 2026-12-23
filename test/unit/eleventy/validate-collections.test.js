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

const validateTemplateCollections = (dir, configure) => {
  const config = createMockEleventyConfig();
  if (configure) configure(config, dir);
  configureCollectionValidation(config, dir);
  return config.eventHandlers["eleventy.before"]();
};

const checkFiles = (files, configure) =>
  withTempDirAsync("collection-validation", async (dir) => {
    for (const [name, content] of Object.entries(files)) {
      fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
      createTempFile(dir, name, content);
    }
    await validateTemplateCollections(dir, configure);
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
      "_posts/story.md": "---\ntags: stories\n---\nStory",
      "walks/walks.json": '{ "tags": "walks" }',
      "_layouts/article.html":
        "---\ntags: [articles, hidden]\n---\n{{ content }}",
      "story.md":
        "---\nlayout: ./article\ntags: special\neleventyExcludeFromCollections: hidden\n---",
      "views/page.html": `{{ collections.products.size }} {{ collections.all }}
{{ collections.team }} {{ collections.walks }}
{{ collections['special'] }} {{ collections.articles }} {{ collections['stories'] }}
{{ collections.size }} {{ collections.length }}
{{ collections.hidden }}`,
    });
    await expect(result).rejects.toThrow(
      new Error(
        "Unregistered collection references found:\n  - views/page.html:5 → collections.hidden\n\nRegister via addCollection() or fix the typo.",
      ),
    );
  });

  test("inherits directory layouts unless a sidecar or page disables them", async () => {
    const result = checkFiles({
      "_layouts/post.html": "---\ntags: news\n---\n{{ content }}",
      "_layouts/custom.html": "---\ntags: custom\n---\n{{ content }}",
      "_layouts/hidden.html": "---\ntags: drafts\n---\n{{ content }}",
      "news/news.11tydata.js": 'export default { layout: "post" };',
      "news/local/first.md": "No header",
      "news/highlight.11tydata.js": 'export default { layout: "custom" };',
      "news/highlight.md": "Highlight",
      "drafts/drafts.11tydata.js": 'export default { layout: "hidden" };',
      "drafts/private.md": "---\nlayout: false\n---",
      "drafts/other.md": "Other",
      "drafts/other.11tydata.js": "export default { layout: false };",
      "index.html":
        "{{ collections.news }} {{ collections.custom }} {{ collections.drafts }}",
    });
    await expect(result).rejects.toThrow(
      "found:\n  - index.html:1 → collections.drafts\n\nRegister",
    );
  });

  test.each([
    [{}, "articles", "features"],
    [
      { "_data/layout.js": 'export default "feature";' },
      "features",
      "articles",
    ],
    [
      { "post.11tydata.js": "export default { layout: false };" },
      "general",
      "articles",
    ],
  ])("resolves global defaults below module and local overrides: %j", async (files, active, inactive) => {
    const result = checkFiles({
      "_data/layout.json": '"article"',
      "_data/tags.json": '["general"]',
      "_layouts/article.html": "---\ntags: articles\n---\n{{ content }}",
      "_layouts/feature.html": "---\ntags: features\n---\n{{ content }}",
      "post.md": "Post without a header",
      "_includes/nav.html": `{{ collections.general }} {{ collections.${active} }} {{ collections.${inactive} }}`,
      ...files,
    });
    await expect(result).rejects.toThrow(
      `found:\n  - _includes/nav.html:1 → collections.${inactive}\n\nRegister`,
    );
  });

  test("applies directory and page exclusions after layout data but before front matter", async () => {
    const result = checkFiles({
      "_layouts/article.html":
        "---\ntags: special\neleventyExcludeFromCollections: true\n---",
      "news/news.11tydata.js":
        'export default { layout: "article", eleventyExcludeFromCollections: false };',
      "news/local/story.md": "No header",
      "news/local/draft.md": "---\ntags: draft\n---",
      "news/local/draft.11tydata.js":
        'export default { "override:eleventyExcludeFromCollections": ["draft"] };',
      "news/open.md":
        "---\ntags: visible\neleventyExcludeFromCollections: false\n---",
      "news/open.11tydata.js":
        "export default { eleventyExcludeFromCollections: true };",
      "index.html":
        "{{ collections.special }} {{ collections.visible }} {{ collections.draft }}",
    });
    await expect(result).rejects.toThrow(
      "found:\n  - index.html:1 → collections.draft\n\nRegister",
    );
  });

  test("merges literal global module tags with JSON before exclusions", async () => {
    const result = checkFiles({
      "_data/tags.json": '["original"]',
      "_data/tags.js": `export default ["special", 'more', "hidden"];`,
      "_data/eleventyExcludeFromCollections.js": 'export default ["hidden"];',
      "post.md": "No front matter",
      "_includes/nav.html":
        "{{ collections.original }} {{ collections.special }} {{ collections.more }} {{ collections.hidden }}",
    });
    await expect(result).rejects.toThrow(
      "found:\n  - _includes/nav.html:1 → collections.hidden\n\nRegister",
    );
  });

  test("invalid metadata cannot suppress an independent collection error", async () => {
    const result = checkFiles({
      "invalid.md": "---\ntags: [broken\n---",
      "wrong.md": "---\ntags: 1\n---",
      "post.md":
        "---\ntags: [public, hidden]\neleventyExcludeFromCollections: [hidden]\n---",
      "index.html": "{{ collections.public }} {{ collections.hidden }}",
    });
    await expect(result).rejects.toThrow(
      "found:\n  - index.html:1 → collections.hidden\n\nRegister",
    );
  });

  test("ignored drafts neither provide tags nor produce errors for unbuilt templates", async () => {
    await expect(
      checkFiles({
        ".gitignore": "# ignored drafts\n!keep\ndrafts/\n*.skip.html\n",
        "drafts/secret.md": "---\ntags: secret\n---\nSecret",
        "drafts/broken.html": "{{ collections.neverBuilt }}",
        "nested/note.skip.html": "{{ collections.alsoSkipped }}",
        "pages/index.html": "{{ collections.secret }}",
      }),
    ).rejects.toThrow(
      "found:\n  - pages/index.html:1 → collections.secret\n\nRegister",
    );
  });

  test("honors configured passthrough exclusions and custom layouts directory", async () => {
    await expect(
      checkFiles(
        {
          "_templates/article.html":
            "---\ntags: customLayout\n---\n{{ content }}",
          "static/raw.html":
            "---\ntags: staticOnly\n---\n{{ collections.ignored }}",
          "post.md": "---\nlayout: article\n---\nHello",
          "index.html":
            "{{ collections.customLayout }} {{ collections.staticOnly }}",
        },
        (config, dir) => {
          config.directories = {
            input: dir,
            output: path.join(dir, "_site"),
            data: path.join(dir, "_data"),
            includes: path.join(dir, "_includes"),
            layouts: path.join(dir, "_templates"),
          };
          config.passthroughCopies = {
            [path.join(dir, "static")]: true,
          };
        },
      ),
    ).rejects.toThrow(
      "found:\n  - index.html:1 → collections.staticOnly\n\nRegister",
    );
  });

  test("discovers templates and parent .eleventy.js registrations when data, includes, and layouts share the input root", async () => {
    await withTempDirAsync("shared-root-discovery", async (root) => {
      createTempFile(
        root,
        ".eleventy.js",
        'export default (cfg) => cfg.addCollection("customFromConfig", () => []);',
      );
      const input = path.join(root, "content");
      fs.mkdirSync(input, { recursive: true });
      createTempFile(
        input,
        "index.html",
        "{{ collections.customFromConfig }} {{ collections.missingFromRoot }}",
      );
      await expect(
        validateTemplateCollections(input, (config) => {
          config.directories = {
            input,
            output: path.join(root, "_site"),
            data: input,
            includes: input,
            layouts: input,
          };
        }),
      ).rejects.toThrow(
        "found:\n  - index.html:1 → collections.missingFromRoot\n\nRegister",
      );
    });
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
