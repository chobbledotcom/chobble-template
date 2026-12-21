import { beforeAll, expect, test } from "vitest";
import { checkMappedFiles } from "#test/test-utils/check-mapped-files.js";

const checkReferences = (pages) =>
  checkMappedFiles(
    pages,
    { checkJs: false },
    {
      ".eleventy.js": `export default function (config) {
        config.addCollection("featured", api => api.getFilteredByTag("news"));
      }`,
      "src/_layouts/article.html": "{{ content }}",
      "src/_includes/aside.html": "<aside>Info</aside>",
      "src/snippets/promo.md":
        "---\nblocks: [{ type: markdown, content: Offer }]\n---",
      "src/files/spec.txt": "Product specification",
      "src/images/card.svg": "<svg/>\n",
      "src/guide-categories/help.md": "# Help",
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
    "src/pages/computed.md": `---
thumbnail: /images/old.svg
gallery: [missing.svg]
eleventyComputed:
  thumbnail: /images/card.svg
  gallery[0]: card.svg
---`,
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
  - { type: items, collection: featured }
  - { type: items, collection: notices }
  - type: video-cards
    videos: [{ id: dQw4w9WgXcQ, name: Video, thumbnail_url: "" }]
  - { type: items-array, items: [news/, src/news/spring.md, landing/, offers] }
  - type: downloads
    items: [{ file: /files/spec.txt, label: Specification }]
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
{{ '/files/spec.txt' | fileInfo | json }}`,
  });
  expect(result.output).toBe("");
  expect(result.status).toBe(0);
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
    "src/excluded.yml": "blocks: [{ type: items, collection: hidden }]",
    "src/relative.yml": "blocks: [{ type: include, file: ./unknown.html }]",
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
  ["excluded.yml", 1, "hidden"],
  ["relative.yml", 1, "./unknown.html"],
  ["single.yml", 1, "landing/card.html"],
  ["missing.md", 1, "utils/no.html"],
  ["video.yml", 3, "bad.jpg"],
  ["new.md", 2, "portrait.png"],
  ["post.html", 1, "post.png"],
])("reports %s line %i at the broken reference %s", (file, line, value) => {
  const messages = errors
    .split("\n")
    .filter((message) => message.includes(`${file}(${line},`));
  expect(messages.some((message) => message.includes(value))).toBe(true);
});
