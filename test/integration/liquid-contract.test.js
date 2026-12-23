import { expect, test } from "vitest";
import { siteTargets } from "#scripts/lib/liquid-targets.js";
import { checkLiquidContract } from "#test/test-utils/liquid-contract.js";
import { path, withTempDirAsync } from "#test/test-utils.js";

const snippetConfig = `import { configureFileUtils } from "#eleventy/file-utils.js";
export default (config) => {
  configureFileUtils(config);
  config.directoryData = { snippets: { permalink: false, layout: null } };
  return { dir: { input: "src", layouts: "_layouts" } };
};`;

const blockValidationAssets = {
  "src/_data/eleventyComputed.js": `import { applyBlockDefaults, collectBlockErrors } from "#utils/block-schema.js";
export default {
  blocks: (data) => {
    if (!data.blocks) return data.blocks;
    const errors = collectBlockErrors(data.blocks, " in " + data.page.inputPath);
    if (errors.length) throw new Error(errors.join("\\n"));
    return data.blocks.map(applyBlockDefaults);
  },
};`,
};

// Each project starts tsc, the mapper and the engine in child processes.
const contract = (name, files, expected, extra) =>
  test(name, () => checkLiquidContract({ files, expected, ...extra }), 15000);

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

contract(
  "ignored drafts neither build, register tags, nor trigger mapper diagnostics",
  {
    "src/drafts/wip.md": "---\ntags: secret\n---\n{{ site.nonexistent }}",
    "src/pages/live.md": `---
blocks:
  - { type: items, collection: ⟦secret⟧secret }
---
Live`,
  },
  { "pages/live/index.html": "<p>Live</p>\n" },
  { assets: { ".eleventyignore": "src/drafts/\n" } },
);

contract(
  "blank YAML values, omitted keys, empty lists and populated lists align on size, first and last",
  {
    "src/pages/nulls.md": `---
blank_list:
empty_list: []
populated: [alpha, beta]
---
B:{{ blank_list.size }}|{{ blank_list.first }}|{{ blank_list.last }}|{% if blank_list.size > 0 %}yes{% else %}no{% endif %}
O:{{ gallery.size }}|{{ gallery.first }}|{{ gallery.last }}|{% if gallery.size > 0 %}yes{% else %}no{% endif %}
E:{{ empty_list.size }}|{{ empty_list.first }}|{{ empty_list.last }}|{% if empty_list.size > 0 %}yes{% else %}no{% endif %}
P:{{ populated.size }}|{{ populated.first }}|{{ populated.last }}|{% if populated.size > 0 %}{{ populated.first | upcase }}{% endif %}`,
  },
  {
    "pages/nulls/index.html":
      "<p>B:|||no\nO:|||no\nE:0|||no\nP:2|alpha|beta|ALPHA</p>\n",
  },
);

contract(
  "strip_html, truncate, cycle and render preserve runtime behavior and isolated scope",
  {
    "src/_includes/hashtag-text.html":
      "[{{ text | strip_html | truncate: 8, '..' }}]",
    "src/pages/tags.md": `---
entries: ["<b>Hello World</b>", "<i>Second Item</i>"]
single: "<em>Solo Value</em>"
---
{% assign text = "CallerOnly" %}
{% include 'hashtag-text.html' %}
{% render 'hashtag-text.html', text: single %}
{% render 'hashtag-text.html' with single as text %}
{% render 'hashtag-text.html' for entries as text %}
{% for entry in entries %}{% cycle 'row': 'odd', 'even' %}:{{ entry | strip_html | truncate: 8 }};{% endfor %}`,
  },
  {
    "pages/tags/index.html":
      "<p>[Caller..]\n[Solo V..]\n[Solo V..]\n[Hello ..][Second..]\nodd:Hello...;even:Secon...;</p>\n",
  },
);

contract(
  "render rejects unpassed caller locals and cycle diagnoses typos",
  {
    "src/_includes/hashtag-text.html": "[{{ text }}]",
    "src/pages/isolated.md": `---
entry: { title: Ok }
---
{% assign text = "Hidden" %}
⟦'text'⟧{% render 'hashtag-text.html' %}
{% cycle entry.title, entry.⟦'titel'⟧titel %}`,
  },
  {
    "pages/isolated/index.html": "<p>[]\nOk</p>\n",
  },
);

contract(
  "unsupported Liquid tags fail explicitly rather than being skipped",
  {
    "src/pages/unsupported.md":
      "⟦Unsupported Liquid tag: increment⟧{% increment counter %}",
  },
  {
    "pages/unsupported/index.html": "<p>0</p>\n",
  },
);

contract(
  "custom and tag collections share discovery across YAML and Liquid while distinguishing shapes",
  {
    "src/posts/first.md": "---\nname: First Post\ntags: posts\n---\nBody",
    "src/pages/overview.md": `---
blocks:
  - { type: items, collection: featured }
  - { type: items, collection: posts }
---
F:{{ collections.featured.size }}|{{ collections.featured | size }}|P:{{ collections.posts.size }}|{{ collections.posts.first.data.name }}`,
  },
  {
    "posts/first/index.html": "<p>Body</p>\n",
    "pages/overview/index.html": "<p>F:1|1|P:1|First Post</p>\n",
  },
  {
    eleventyConfig: `export default (config) => {
      config.addCollection("featured", (api) => api.getFilteredByTag("posts"));
      return { dir: { input: "src", layouts: "_layouts" } };
    };`,
  },
);

contract(
  "collection typos fail in both YAML and Liquid and custom collections are not typed as tag arrays",
  {
    "src/posts/first.md": "---\nname: First Post\ntags: posts\n---\nBody",
    "src/pages/typos.md": `---
blocks:
  - { type: items, collection: ⟦featuerd⟧featuerd }
---
{{ collections.⟦'featuerd'⟧featuerd.size }}
{{ ⟦not assignable⟧collections.featured | sortItems }}`,
  },
  {
    "posts/first/index.html": "<p>Body</p>\n",
    "pages/typos/index.html": "<p>[object Object]</p>\n",
  },
  {
    eleventyConfig: `import { configureFilters } from "#eleventy/filters.js";
    export default (config) => {
      configureFilters(config);
      config.addCollection("featured", (api) => api.getFilteredByTag("posts"));
      return { dir: { input: "src", layouts: "_layouts" } };
    };`,
  },
);

contract(
  "dotted and competing snippet names resolve identically across mapper, CMS paths, languages, and dynamic refs",
  {
    "src/snippets/promo.md":
      "---\nblocks: [{ type: markdown, content: Base }]\n---\nBody Base",
    "src/snippets/promo.v2.md":
      "---\nblocks: [{ type: markdown, content: Version 2 }]\n---\nBody V2",
    "src/snippets/es/promo.v2.md":
      "---\nblocks: [{ type: markdown, content: Version 2 ES }]\n---\nBody V2 ES",
    "src/pages/snippets.liquid": `---
chosen: promo.v2
blocks:
  - { type: snippet, reference: promo }
  - { type: snippet, reference: promo.v2 }
  - { type: snippet, reference: src/snippets/promo.v2.md }
  - { type: snippet, reference: "{{ chosen }}" }
---
{{ 'promo' | snippet_blocks | json }}
{{ 'promo.v2' | snippet_blocks | json }}
{{ 'src/snippets/promo.v2.md' | snippet_blocks | json }}
{{ 'promo.v2' | snippet_blocks: 'es' | json }}
{{ 'promo.v2' | snippet_blocks: 'de' | json }}
{{ chosen | snippet_blocks | json }}
{% render_snippet 'promo.v2', '', 'es' %}{% render_snippet 'promo.v2', '', 'de' %}`,
  },
  {
    "pages/snippets/index.html":
      '[{"type":"markdown","content":"Base","dark":false}]\n' +
      '[{"type":"markdown","content":"Version 2","dark":false}]\n' +
      '[{"type":"markdown","content":"Version 2","dark":false}]\n' +
      '[{"type":"markdown","content":"Version 2 ES","dark":false}]\n' +
      '[{"type":"markdown","content":"Version 2","dark":false}]\n' +
      '[{"type":"markdown","content":"Version 2","dark":false}]\n' +
      "<p>Body V2 ES</p>\n<p>Body V2</p>\n",
  },
  { eleventyConfig: snippetConfig },
);

contract(
  "invalid static snippet references fail both mapper and runtime while dynamic missing paths still fail at build time",
  {
    "src/snippets/promo.md":
      "---\nblocks: [{ type: markdown, content: Base }]\n---",
    "src/pages/bad-snippet.md": `---
missing_name: promo.v3
blocks:
  - { type: snippet, reference: ⟦promo.v3⟧promo.v3 }
  - { type: snippet, reference: "{{ missing_name }}" }
---
{{ missing_name | snippet_blocks | size }}`,
  },
  /Snippet block references "promo\.v3", but src\/snippets\/ has no such snippet/,
  { eleventyConfig: snippetConfig },
);

contract(
  "runtime block validation fills null defaults, preserves false/0/empty/pipe items, and rejects whitespace-only required text",
  {
    "src/pages/valid-blocks.liquid": `---
blocks:
  - type: contact-form
    dark: false
    submit_text: ""
    fields:
      - { label: Email, name: null, type: null, required: null, rows: 0 }
  - type: stats
    style: null
    items: ["2|Pages", { value: "0", label: Zero }]
---
{{ blocks | json }}`,
  },
  {
    "pages/valid-blocks/index.html":
      '[{"type":"contact-form","dark":false,"submit_text":"",' +
      '"fields":[{"label":"Email","name":"Email","type":"text","required":false,"rows":0}],' +
      '"redirect":"/thank-you/"},' +
      '{"type":"stats","style":"ledger","items":["2|Pages",{"value":"0","label":"Zero"}],"dark":false}]',
  },
  { assets: blockValidationAssets },
);

contract(
  "runtime block validation still fails the build on blank whitespace required text",
  {
    "src/pages/blank-content.md": `---
blocks:
  - type: markdown
    content: "   "
---`,
  },
  /Block "markdown" is missing required "content" field/,
  { assets: blockValidationAssets },
);

test("siteTargets watches project and input ignore files for watch invalidation", async () => {
  await withTempDirAsync("targets-watch-ignores", async (dir) => {
    const src = path.join(dir, "src");
    const { watchedFiles } = await siteTargets(src);
    expect(watchedFiles).toEqual(
      expect.arrayContaining([
        path.join(dir, ".eleventy.js"),
        path.join(dir, ".gitignore"),
        path.join(dir, ".eleventyignore"),
        path.join(src, ".eleventyignore"),
      ]),
    );
  });
});
