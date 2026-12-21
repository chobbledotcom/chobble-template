import { test } from "vitest";
import { checkLiquidContract } from "#test/test-utils/liquid-contract.js";

// Each project starts tsc, the mapper and the engine in child processes.
const contractTimeout = 15000;

test(
  "computed writes preserve sibling fields and existing array entries",
  () => {
    checkLiquidContract({
      files: {
        "src/pages/indexed.md": `---
groups:
  - { title: [Before], label: Label, inner: [{ part: A }] }
  - { title: [Unchanged], detail: Detail }
eleventyComputed:
  "groups[0].title": After
  "groups[0].inner[0].caption": New
---
{{ groups.first.label }} {{ groups.first.title | strip }}
{{ groups[1].title | join: ", " }} {{ groups.last.detail }}
{{ groups.first.inner.first.part }} {{ groups.first.inner.first.caption }}`,
      },
      expected: {
        "pages/indexed/index.html":
          "<p>Label After\nUnchanged Detail\nA New</p>\n",
      },
    });
  },
  contractTimeout,
);

test(
  "a sliced list retains optional fields in loops and map",
  () => {
    checkLiquidContract({
      files: {
        "src/pages/links.md": `---
links: [{ title: Plain }, { title: Linked, href: /target/ }]
---
{% for link in links %}{% if link.href %}{{ link.href | upcase }}{% endif %}{% endfor %}
{% assign selected = links | slice: 0, 2 %}
{% for link in selected %}{% if link.href %}{{ link.href | upcase }}{% endif %}{% endfor %}
{{ links[1].href }} {{ selected | map: 'href' | join: ',' }} {{ links | map: 'href' | join: ',' }}`,
      },
      expected: {
        "pages/links/index.html":
          "<p>/TARGET/</p>\n<p>/TARGET/\n/target/ ,/target/ ,/target/</p>\n",
      },
    });
  },
  contractTimeout,
);

test(
  "multi-item pagination passes a nested alias into a typed partial",
  () => {
    checkLiquidContract({
      files: {
        "src/_includes/hashtag-text.html": "[{{ text | upcase }}]",
        "src/pages/list.md": `---
catalog:
  'regional.items': [{ title: East }, { title: West }, { title: North }]
pagination: { data: "catalog['regional.items']", size: 2, alias: batch.list }
---
{% for entry in batch.list %}{% include 'hashtag-text.html', text: entry.title %}{% endfor %}
{{ pagination.pages.first.first.title }} {{ pagination.pageNumber }}`,
      },
      expected: {
        "pages/list/index.html": "<p>[EAST][WEST]\nEast 0</p>\n",
        "pages/list/1/index.html": "<p>[NORTH]\nEast 1</p>\n",
      },
    });
  },
  contractTimeout,
);

test(
  "alias typos are diagnosed where Liquid silently renders blanks",
  () => {
    checkLiquidContract({
      files: {
        "src/pages/alias-typo.md": `---
entries: [{ title: Plain }, { title: Linked, href: /target/ }]
pagination: { data: entries, size: 1, alias: current }
---
{{ current.title }}: ({{ current.⟦'hreff'⟧hreff }})`,
      },
      expected: {
        "pages/alias-typo/index.html": "<p>Plain: ()</p>\n",
        "pages/alias-typo/1/index.html": "<p>Linked: ()</p>\n",
      },
    });
  },
  contractTimeout,
);

test(
  "a block string cannot see a sibling's captured local",
  () => {
    checkLiquidContract({
      files: {
        "src/blocks.liquid": `---
name: Offer
blocks:
  - type: markdown
    content: '{% capture label %}{{ name | upcase }}{% endcapture %}{{ label }}'
  - type: markdown
    content: >-
      {{ name }}: ({{ ⟦'label'⟧label }})
---
{{ blocks | render_block_liquid | map: 'content' | join: '/' }}`,
      },
      expected: { "blocks/index.html": "OFFER/Offer: ()" },
    });
  },
  contractTimeout,
);

test(
  "a missing partial is rejected by both the mapper and the engine",
  () => {
    checkLiquidContract({
      files: { "src/index.html": "{% include ⟦missing.html⟧'missing.html' %}" },
      expected: /Failed to lookup "missing\.html"/,
    });
  },
  contractTimeout,
);

test(
  "an unterminated header fails before body rendering",
  () => {
    checkLiquidContract({
      files: { "src/index.md": "⟦Missing closing⟧---\nname: Hello\n" },
      expected: /Missing closing --- for front matter/,
    });
  },
  contractTimeout,
);
