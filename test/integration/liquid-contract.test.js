import { test } from "vitest";
import { checkLiquidContract } from "#test/test-utils/liquid-contract.js";

// Each project starts tsc, the mapper and the engine in child processes.
const contract = (name, files, expected) =>
  test(name, () => checkLiquidContract({ files, expected }), 15000);

contract(
  "computed writes preserve sibling fields and existing array entries",
  {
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
  {
    "pages/indexed/index.html": "<p>Label After\nUnchanged Detail\nA New</p>\n",
  },
);

contract(
  "heterogeneous lists retain optional fields through loops, slice, map, first and last",
  {
    "src/pages/links.md": `---
links: [{ title: Plain }, { title: Linked, href: /target/ }]
---
{% for link in links %}{% if link.href %}{{ link.href | upcase }}{% endif %}{% endfor %}
{% assign selected = links | slice: 0, 2 %}
{% for link in selected %}{% if link.href %}{{ link.href | upcase }}{% endif %}{% endfor %}
{{ links[1].href }} {{ selected | map: 'href' | join: ',' }} {{ links | map: 'href' | join: ',' }}
{% assign a = links | first %}{% assign b = links | last %}
First: {% if a.href %}{{ a.href | upcase }}{% else %}plain{% endif %}
Last: {% if b.href %}{{ b.href | upcase }}{% endif %}`,
  },
  {
    "pages/links/index.html":
      "<p>/TARGET/</p>\n<p>/TARGET/\n/target/ ,/target/ ,/target/</p>\n<p>First: plain\nLast: /TARGET/</p>\n",
  },
);

contract(
  "multi-item pagination passes a nested alias into a typed partial",
  {
    "src/_includes/hashtag-text.html": "[{{ text | upcase }}]",
    "src/pages/list.md": `---
catalog:
  'regional.items': [{ title: East }, { title: West }, { title: North }]
pagination: { data: "catalog['regional.items']", size: 2, alias: batch.list }
---
{% for entry in batch.list %}{% include 'hashtag-text.html', text: entry.title %}{% endfor %}
{{ pagination.pages.first.first.title }} {{ pagination.pageNumber }}`,
  },
  {
    "pages/list/index.html": "<p>[EAST][WEST]\nEast 0</p>\n",
    "pages/list/1/index.html": "<p>[NORTH]\nEast 1</p>\n",
  },
);

contract(
  "alias typos are diagnosed where Liquid silently renders blanks",
  {
    "src/pages/alias-typo.md": `---
entries: [{ title: Plain }, { title: Linked, href: /target/ }]
pagination: { data: entries, size: 1, alias: current }
---
{{ current.title }}: ({{ current.⟦'hreff'⟧hreff }}{{ current.⟦'titel'⟧titel }})`,
  },
  {
    "pages/alias-typo/index.html": "<p>Plain: ()</p>\n",
    "pages/alias-typo/1/index.html": "<p>Linked: ()</p>\n",
  },
);

contract(
  "a block string cannot see a sibling's captured local",
  {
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
  { "blocks/index.html": "OFFER/Offer: ()" },
);

contract(
  "a missing partial is rejected by both the mapper and the engine",
  { "src/index.html": "{% include ⟦missing.html⟧'missing.html' %}" },
  /Failed to lookup "missing\.html"/,
);

contract(
  "an unterminated header fails before body rendering",
  { "src/index.md": "⟦Missing closing⟧---\nname: Hello\n" },
  /Missing closing --- for front matter/,
);
