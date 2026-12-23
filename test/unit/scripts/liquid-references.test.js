import { beforeAll, expect, test } from "vitest";
import { checkMappedFiles } from "#test/test-utils/check-mapped-files.js";

const checkReferences = (pages) =>
  checkMappedFiles(
    pages,
    { checkJs: false },
    {
      ".eleventy.js": `export default function (config) {
        config.addCollection("featured", api => api.getFilteredByTag("news"));
        config.directoryData = {
          announcements: { layout: "notice" },
          stories: { layout: "unused" },
        };
      }`,
      "src/_layouts/article.html":
        "---\nlayout: base\ntags: article\n---\n{{ content }}",
      "src/_layouts/base.liquid":
        "---\ntags: [inherited, private]\n---\n{{ content }}",
      "src/_layouts/unused.html": "---\ntags: unused\n---\n{{ content }}",
      "src/_layouts/notice.html": "---\ntags: bulletins\n---\n{{ content }}",
      "src/announcements/latest.md": "No front matter",
      "src/_layouts/story.html":
        "---\ntags: from-directory\n---\n{{ content }}",
      "src/stories/stories.11tydata.js": 'export default { layout: "story" };',
      "src/stories/latest.md": "# No front matter",
      "src/_posts/story.md": "---\ntags: stories\n---\nStory",
      "src/_data/layout.json": '"default"',
      "src/_data/tags.js": 'export default ["global-news"];',
      "src/_layouts/default.html":
        "---\ntags: global-stories\n---\n{{ content }}",
      "src/news/latest.md":
        "---\nlayout: article\ntags: latest\neleventyExcludeFromCollections: private\n---\nNews",
      "src/_includes/aside.html": "<aside>Info</aside>",
      "src/_includes/form/field.html": "<label>{{ label }}</label>",
      "src/_includes/design-system/blocks/card.html": "Card",
      "src/_includes/shared.liquid": "Shared",
      "src/pages/local.liquid": "Local",
      "src/snippets/promo.md":
        "---\nblocks: [{ type: markdown, content: Offer }]\n---",
      "src/files/spec.txt": "Product specification",
      "src/files/.spec.txt": "Hidden specification",
      "src/.posts/story.md": "---\ntags: dotposts\n---\nStory",
      "src/images/card.svg": "<svg/>\n",
      "src/guide-categories/help.md": "# Help",
      "src/guide-categories/2026-01-01-support.md": "# Support",
      "src/guide-categories/events/index.md": "# Events",
      "src/news/news.11tydata.js": `export default { tags: ["news", 'notices'] };`,
      "src/_includes/legal.txt": "Hello {{ name }}",
      "src/landing/card.html": "Card",
      "src/offers/banner.liquid": "Offer",
      "src/utils/map.xml": "<map/>",
      "src/pages/excluded.md": "---\ntags: 1\n---",
      "src/news/spring.md":
        "---\ntags: [special, hidden]\neleventyExcludeFromCollections: hidden\n---\n# Spring",
      "src/utils/fragment.html": "<span>News</span>",
      "src/utils/footer.liquid": "{{ site.name }}",
    },
  );

test("resolves local files, CMS paths and collection tags without treating generated values as filenames", () => {
  const result = checkReferences({
    "src/pages/start.md": `{% include './local' %}
{% include '../utils/footer' %}`,
    "src/_includes/form/wrapper.html": `{% include './field.html', id: 'a', label: 'Name' %}
{% include '../shared' %}`,
    "src/includes.yml": `blocks:
  - { type: include, file: ./card.html }
  - { type: include, file: ../../aside.html }
  - type: html
    content: "{% include './shared.liquid' %}"`,
    "src/pages/computed.md": `---
thumbnail: /images/old.svg
gallery: [missing.svg]
eleventyComputed:
  thumbnail: /images/card.svg
  gallery[0]: card.svg
---`,
    "src/pages/dotted.md": "---\nlayout: ./base\n---",
    "src/pages/nested.md": "---\nlayout: section/../article.html\n---",
    "src/guide-pages/support.md": "---\nguide-category: support\n---",
    "src/guide-pages/events.md": "---\nguide-category: events\n---",
    "src/guide-pages/intro.md": `---
layout: article
thumbnail: /images/card.svg
gallery: [card.svg, images/card.svg, https://example.org/photo.jpg]
guide-category: src/guide-categories/help.md
blocks:
  - { type: snippet, reference: promo }
  - { type: snippet, reference: src/snippets/promo.md }
  - { type: include, file: aside.html }
  - { type: include, file: utils/fragment.html }
  - { type: include, file: ./aside.html }
  - { type: items, collection: news }
  - { type: items, collection: special }
  - { type: items, collection: article }
  - { type: items, collection: inherited }
  - { type: items, collection: latest }
  - { type: items, collection: from-directory }
  - { type: items, collection: stories }
  - { type: items, collection: global-stories }
  - { type: items, collection: global-news }
  - { type: items-array, items: [_posts/story.md, _posts/] }
  - { type: items, collection: featured }
  - { type: items, collection: notices }
  - type: video-cards
    videos: [{ id: dQw4w9WgXcQ, name: Video, thumbnail_url: "" }]
  - { type: items-array, items: [news/, src/news/spring.md, landing/, offers] }
  - type: downloads
    items:
      - { file: /files/spec.txt, label: Specification }
      - { file: /files/.spec.txt, label: Hidden }
  - { type: items, collection: dotposts }
  - { type: items, collection: bulletins }
  - { type: hero, content: News, image: card.svg }
  - { type: hero, content: Welcome, image: 'https://cdn.example.org/logo.png' }
  - { type: hero, content: Heading, image: '{{ page.url }}' }
---
{% image 'card.svg', 'Card' %}
{% include 'aside.html' %}
{% include 'utils/fragment.html' %}
{{ 'promo' | snippet_blocks | size }}
{{ 'utils/fragment.html' | renderFile: site }}
{{ 'utils/footer' | renderFile: site }}
{{ 'aside.html' | renderFile: site }}
{{ './aside.html' | renderFile }}
{% include './aside.html' %}
{{ 'legal.txt' | renderFile: site }}
{{ 'utils/map.xml' | renderFile: site }}
{{ './files/spec.txt' | fileInfo | json }}
{{ '/files/spec.txt' | fileInfo | json }}`,
  });
  expect(result.output).toBe("");
  expect(result.status).toBe(0);
}, 15000);

test("configured global and directory layouts take precedence over data files without executing imports", () => {
  const { status, output } = checkMappedFiles(
    {
      "src/list.yml": `blocks:
  - { type: items, collection: specials }
  - { type: items, collection: globalnews }`,
    },
    { checkJs: false },
    {
      ".eleventy.js": `import { directoryData as sections } from "#collections/directory-data.js";
        export default config => {
          config.globalData = { layout: "default" };
          config.directoryData = sections;
        };`,
      "src/_data/layout.json": '"unused"',
      "src/index.md": "No explicit layout",
      "src/_layouts/default.html": "---\ntags: globalnews\n---",
      "src/_lib/collections/directory-data.js": `throw new Error("must not run");
        export const directoryData = { "news/events": { layout: "article" } };`,
      "src/news/events/story.md": "Event",
      "src/_layouts/article.html": "---\ntags: specials\n---",
    },
  );
  expect(status, output).toBe(0);
}, 15000);

test("ignored drafts neither supply targets nor fail type checking and watch ignore files", async () => {
  const { status, output } = checkMappedFiles(
    {
      "src/drafts/wip.md": "---\ntags: secret\n---\n{{ site.nonexistent }}",
      "src/static/raw.html":
        "---\ntags: staticTag\n---\n{{ site.nonexistent }}",
      "src/pages/live.md": `---
blocks:
  - { type: items, collection: secret }
  - { type: items, collection: staticTag }
  - type: downloads
    items: [{ file: /static/raw.html, label: Raw }]
---`,
    },
    { checkJs: false },
    {
      ".eleventy.js": `export default config => {
        config.passthroughCopies = { "src/static": true };
        return { dir: { input: "src", layouts: "_layouts" } };
      };`,
      ".gitignore": "drafts/\n",
    },
  );
  expect(status).not.toBe(0);
  expect(output).not.toContain("wip.md");
  expect(output).not.toContain("raw.html");
  expect(output).toContain("live.md(3,");
  expect(output).toContain("live.md(4,");
  expect(output).not.toContain("live.md(6,");
}, 15000);

let errors = null;
beforeAll(() => {
  const result = checkReferences({
    "src/list.yml": `blocks:
  - { type: snippet, reference: spring }
  - { type: include, file: article.html }
  - { type: items, collection: newz }
  - { type: items-array, items: [news, news/winter.md, old/] }
  - type: downloads
    items: [{ file: /files/card.svg, label: Missing }]
  - type: hero
    image: spec.txt
    content: '{{ site.badfield }}'`,
    "src/guide-pages/start.md": `---
layout: aside
thumbnail: /images/missing.svg
gallery: [images/card.svg, images/other.jpg]
guide-category: promo
---
{% image 'missing.png', 'Photo' %}
{{ 'no-snippet' | snippet_blocks | size }}
{{ '/files/lost.txt' | fileInfo }}`,
    "src/pages/computed-missing.md": `---
eleventyComputed:
  thumbnail: /images/lost.svg
  gallery: [bad-gallery.jpg]
---`,
    "src/pages/bad-tags.md": "---\ntags: 1\n---\n{{ site.badTagField }}",
    "src/excluded.yml": `blocks:
  - { type: items, collection: hidden }
  - { type: items, collection: unused }
  - { type: items, collection: private }`,
    "src/guide-pages/wrong.md": "---\nguide-category: index\n---",
    "src/relative.yml": "blocks: [{ type: include, file: ./unknown.html }]",
    "src/pages/includes.md": `---
blocks:
  - type: html
    content: |
      {% include 'utils/fragment.html' %}
      {% include 'shared' %}
      {% include './local.liquid' %}
---
{% include './missing.html' %}
{% include '../missing.html' %}
{{ './local' | renderFile }}
{% include 'aside.html', unknownArg: 'bad' %}`,
    "src/_includes/form/invalid.html": `{% include './field.html', id: 'a', label: 42 %}
{% include '../form/field.html', id: 'b', label: 42 %}
{% include '_includes/form/field.html', id: 'c', label: 42 %}`,
    "src/single.yml":
      "blocks: [{ type: items-array, items: [landing/card.html] }]",
    "src/pages/missing.md": "{{ 'utils/no.html' | renderFile: site }}",
    "src/video.yml": `blocks:
  - type: video-cards
    videos: [{ id: example, name: Video, thumbnail_url: bad.jpg }]`,
    "src/reviews/new.md": "---\navatar: portrait.png\n---",
    "src/_includes/post.html": "{% image 'post.png', 'Cover' %}",
  });
  expect(result.status).not.toBe(0);
  errors = result.output;
}, 15000);

test.each([
  ["list.yml", 2, "spring"],
  ["list.yml", 3, "article.html"],
  ["list.yml", 4, "newz"],
  ["list.yml", 5, "news/winter.md"],
  ["list.yml", 5, "old/"],
  ["list.yml", 7, "/files/card.svg"],
  ["list.yml", 9, "spec.txt"],
  ["list.yml", 10, "badfield"],
  ["start.md", 2, "aside"],
  ["start.md", 3, "/images/missing.svg"],
  ["start.md", 4, "images/other.jpg"],
  ["start.md", 5, "promo"],
  ["start.md", 7, "missing.png"],
  ["start.md", 8, "no-snippet"],
  ["start.md", 9, "/files/lost.txt"],
  ["computed-missing.md", 3, "/images/lost.svg"],
  ["computed-missing.md", 4, "bad-gallery.jpg"],
  ["bad-tags.md", 2, "not assignable"],
  ["bad-tags.md", 4, "badTagField"],
  ["excluded.yml", 2, "hidden"],
  ["excluded.yml", 3, "unused"],
  ["excluded.yml", 4, "private"],
  ["wrong.md", 2, "index"],
  ["relative.yml", 1, "./unknown.html"],
  ["includes.md", 5, "utils/fragment.html"],
  ["includes.md", 6, "shared"],
  ["includes.md", 7, "./local.liquid"],
  ["includes.md", 9, "./missing.html"],
  ["includes.md", 10, "../missing.html"],
  ["includes.md", 11, "./local"],
  ["includes.md", 12, "unknownArg"],
  ["invalid.html", 1, "number"],
  ["invalid.html", 2, "number"],
  ["invalid.html", 3, "number"],
  ["single.yml", 1, "landing/card.html"],
  ["missing.md", 1, "utils/no.html"],
  ["video.yml", 3, "bad.jpg"],
  ["new.md", 2, "portrait.png"],
  ["post.html", 1, "post.png"],
])("reports %s line %i at the broken reference %s", (file, line, value) => {
  const messages = errors
    .split("\n")
    .filter((message) => message.includes(`${file}(${line},`));
  expect(messages, errors).toEqual(
    expect.arrayContaining([expect.stringContaining(value)]),
  );
});
