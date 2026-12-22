import { beforeAll, expect, test } from "vitest";
import { checkMappedFiles } from "#test/test-utils/check-mapped-files.js";

// Group files by compiler phase. Each project starts the real compiler and
// mapper processes, which can exceed the normal 1.5s test timeout.
const checkContent = (files) =>
  checkMappedFiles(
    files,
    { checkJs: false },
    {
      "src/_includes/form/field.html": "<label>{{ label }}</label>",
      "src/_includes/hashtag-text.html": "<span>{{ text }}</span>",
    },
  );

test("checks each render with its own page data, pagination, tags and local bindings", () => {
  const result = checkContent({
    "src/pages/blank.md": "---\nblocks:\n---",
    "src/pages/blank-computed.md": `---
blocks:
eleventyComputed:
  blocks[0].type: markdown
  blocks[0].content: Hello
---`,
    "src/pages/null-computed.md": `---
blocks: null
eleventyComputed:
  blocks[0].type: markdown
  blocks[0].content: Hello
---`,
    "src/pages/nested-computed.md": `---
blocks: [{ type: stats, items: null }]
eleventyComputed:
  blocks[0].items[0]: "2|Pages"
---`,
    "src/pages/null.md": "---\nblocks: null\n---",
    "src/pages/disabled.md": "---\nblocks: false\n---",
    "src/pages/blocks.md": `---
blocks:
  - type: hero
    content: Welcome
    dark: true
    buttons: [{ text: Go, href: / }]
  - type: contact-form
    fields: [{ label: Message, rows: 3 }]
  - type: stats
    items: ['2|Pages', { value: '3', label: Posts }]
---`,
    "src/data.yml": `blocks:
  - type: contact-form
  - type: markdown
    content: Hello`,
    "src/cards.yaml": `- type: cta
  content: Next
  button: { text: Go, href: /next/ }`,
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
    "src/pages/cascade.md": `---
blocks: [{ content: '{{ shadowed }}' }]
override:blocks: [{ type: markdown, content: '{{ extra.label }}' }]
override:extra:
  override:label: Label
override:pagination: { data: collections.docsReferences, size: 1, alias: doc }
override:eleventyComputed:
  override:heading: '{{ doc.slug }}'
---
{{ heading | strip }}`,
    "src/pages/rendered.md": `---
kind: hero
eleventyComputed:
  kind: '{{ kind | upcase }}'
  details:
    type: '{{ site.name | downcase }}'
---
{% if kind == 'HERO' %}Hero{% endif %}
{% if details.type == 'page' %}Page{% endif %}`,
    "src/pages/computed-entries.md": `---
eleventyComputed:
  entries: [{ kind: link, href: /foo/ }, { kind: plain, title: Hello }]
  cards: [{ type: link, href: /bar/ }, { type: plain, title: Hi }]
---
{% for entry in entries %}{% if entry.kind == 'link' %}
  {% include 'hashtag-text.html', text: entry.href %}
{% endif %}{% endfor %}
{% for card in cards %}{% if card.type == 'plain' %}
  {% include 'hashtag-text.html', text: card.title %}
{% endif %}{% endfor %}`,
    "src/pages/extend.md": `---
groups: [{ title: [Before] }]
eleventyComputed:
  groups[1].title: After
  groups[4].note: Sparse
---
{{ groups.first.title | join: ", " }} {{ groups[1].title | strip }}
{{ groups[4].note | upcase }}`,
    "src/pages/links.md": `---
links: [{ title: Plain }, { title: Linked, href: /target/ }]
---
{% for link in links %}{% if link.href %}{{ link.href | upcase }}{% endif %}{% endfor %}
{% assign first_link = links | first %}{% assign last_link = links | last %}
{% if first_link.href %}{{ first_link.href | renderContent: "md" }}{% endif %}
{% if last_link.href %}{{ last_link.href | renderContent: "md" }}{% endif %}
{% assign selected = links | slice: 0, 2 %}
{% for link in selected %}{% if link.href %}{{ link.href | upcase }}{% endif %}{% endfor %}
{{ links[1].href }} {{ selected | map: 'href' | join: ',' }} {{ links | map: 'href' | join: ',' }}`,
    "src/pages/nested-links.md": `---
links: [{ details: { title: Plain } }, { details: { title: Linked, href: /target/ } }]
pagination: { data: links, size: 1, alias: current }
---
{% for link in links %}{% if link.details.href %}{{ link.details.href | renderContent: "md" }}{% endif %}{% endfor %}
{% if current.details.href %}{{ current.details.href | renderContent: "md" }}{% endif %}`,
    "src/pages/replaced.md": `---
count: '2'
permalink: '/{% not_a_tag %}/'
eleventyComputed:
  permalink: '/actual/{{ count | minus: 1 }}/'
---
{{ count | plus: '1' }} {{ count | strip | plus: 0 | minus: '1' }}`,
    "src/pages/computed-type.md": `---
eleventyComputed:
  blocks: [{ type: "{{ 'markdown' }}", content: Hello }]
---`,
    "src/pages/computed-stats.md": `---
eleventyComputed:
  blocks:
    - type: stats
      items:
        - "{{ '2|Pages' | upcase }}"
        - "{% if site.name %}3|Posts{% else %}2|Pages{% endif %}"
---`,
    "src/pages/computed-stat-override.md": `---
blocks:
  - type: stats
    items: [&item "{{ '2|Pages' | upcase }}", "3|Posts"]
override:eleventyComputed:
  override:blocks[0].items[0]: *item
---`,
    "src/pages/replaced-blocks.md": `---
blocks: [{ content: '{% not_a_tag %}' }]
eleventyComputed:
  blocks: [{ type: markdown, content: '{{ site.name }}' }]
---`,
    "src/pages/replaced-field.md": `---
blocks: [{ type: markdown, content: '{% not_a_tag %}' }]
eleventyComputed:
  blocks[0].content: '{{ site.name }}'
---`,
    "src/pages/optional-alias.md": `---
entries: [{ title: Plain }, { title: Linked, href: /target/ }]
pagination: { data: entries, size: 1, alias: current }
---
{% if current.href %}{{ current.href | upcase }}{% endif %}
{% for row in pagination.items %}{{ row.href }}{% endfor %}`,
    "src/pages/variants.md": `---
blocks:
  - { type: hero, content: Welcome, buttons: [{ text: Go, href: / }] }
  - { type: markdown, content: Body }
---
{% for block in blocks %}
  {% if block.type == 'hero' %}{{ block.buttons.first.text }}{% endif %}
{% endfor %}`,
    "src/pages/lookup.md": `---
lookup: { '2026': { title: [Before], label: Label }, other: Other }
eleventyComputed:
  lookup.2026.title: After
---
{{ lookup.other }} {{ lookup['2026'].label }} {{ lookup['2026'].title | strip }}`,
    "src/pages/alias.md": `---
entries: [{ title: New }]
container: { current: { stale: Old }, sibling: OK }
pagination: { data: entries, size: 1, alias: container.current }
---
{{ container.sibling }} {{ container.current.title }}`,
    "src/pages/literal-alias.md": `---
entries: [{ title: New }]
'container.current': Old
pagination: { data: entries, size: 1, alias: container.current }
---
{{ ['container.current'].title }}`,
    "src/pages/literal-key.md": `---
"summary.heading": [A, B]
summary: { heading: [C, D] }
"offers[local]": [{ label: Local }]
pagination: { data: "offers[local]", size: 1, alias: offer }
eleventyComputed:
  "summary.heading": Hello
---
{{ ['summary.heading'] | strip }}
{{ summary.heading | join: ", " }} {{ offer.label }}`,
    "src/pages/computed.md": `---
categories: [A, B]
summary: { labels: [C, D] }
eleventyComputed:
  categories: '{{ categories | join: ", " }}'
  "summary['heading']": '{{ categories | upcase }}'
  summary:
    labels: '{{ summary.labels | join: ", " }}'
  "groups[0].title": '{{ summary.heading }}'
---
{{ categories | downcase }} {{ summary.labels | strip }}
{{ summary.heading }} {{ groups.first.title }}`,
    "src/pages/tags.md": "---\ntags: news\n---\n{{ tags | join: ', ' }}",
    "src/pages/empty.md": `---
name: Example
eleventyComputed: {}
---
{{ site.name }} {{ name | upcase }}`,
    "src/pages/overrides.md": `---
defaults: &defaults
  permalink: /{{ notRendered }}/
  blocks: [{ content: '{{ notRendered }}' }]
entry: &entry
  type: markdown
  content: '{{ overridden }}'
<<: [{ permalink: '/{{ site.name }}/' }, *defaults]
blocks:
  - <<: *entry
    content: '{{ page.url }}'
---`,
    "src/pages/editor.md": `---
name: Editor
pagination:
  data: collections.docsReferences
  size: 1
  alias: doc
permalink: /{{ doc.category }}/{{ doc.slug }}/
eleventyComputed:
  summary:
    heading: '{{ doc.name | upcase }}'
    parts: ['{{ page.url | canonicalUrl }}']
blocks:
  - type: html
    content: |
      {% capture field %}form/field.html{% endcapture %}
      {% include field, id: 'font', label: summary.heading, options: fonts %}
      {{ themeSource.scss }} {{ doc.slug }}
  - type: markdown
    content: '{{ summary.parts.first | escape }}'
---
# {{ summary.heading }}
{% for item in pagination.items %}{{ item.slug }}{% endfor %}
{% include 'hashtag-text.html', text: doc.subtitle %}`,
    "src/pages/list.md": `---
catalog:
  'regional.items': [{ title: East }, { title: West }]
pagination: { data: "catalog['regional.items']", size: 2, alias: batch.list }
---
{% for entry in batch.list %}{{ entry.title }}{% endfor %}
{{ pagination.pages.first.first.title }} {{ pagination.pageNumber }}`,
    "src/pages/literal.md": `---
name: '{{ literal.name }}'
---
{{ name | renderContent: "md" }}`,
    "src/pages/example.md": "{% raw %}{{ literal.example }}{% endraw %}",
    "src/snippets/notice.md": "{{ notLiquid }}",
    "src/files/readme.md": "{{ notATemplate }}",
    "src/content.yaml": "label: '{{ doNotRender }}'\n# {% unknown %}",
  });
  expect(result.status, result.output).toBe(0);
}, 15000);

test("maps syntax errors inside block values and distinguishes site tags from plain Liquid", () => {
  const result = checkContent({
    "src/pages/unclosed.md": `---
blocks:
  - content: |
      Loading
      {% if site.name %}
---`,
    "src/pages/shortcode.md": `---
blocks:
  - content: '{% image "photo.jpg", "alt" %}'
---`,
    "src/filters.yaml": "blocks:\n  - content: '{{ page.url | canonicalUrl }}'",
    "src/pages/list.md": "---\n- type: markdown\n---",
    "src/pages/scalar.md": "---yml\nnews\n---",
    "src/pages/loose.md": "---json\n{title: 'News'}\n---",
    "src/pages/invalid.md": "---\nname: [broken\n---\n# Text",
    "src/pages/unfinished.html": "---\ntags: [news]\n",
  });
  expect(result.status).not.toBe(0);
  expect(result.output).toMatch(/unclosed\.md\(5,7\).*not closed/);
  expect(result.output).toMatch(/shortcode\.md\(3,15\).*image/);
  expect(result.output).toMatch(/filters\.yaml\(2,\d+\).*canonicalUrl/);
  expect(result.output).toMatch(/list\.md.*front matter must be a mapping/i);
  expect(result.output).toMatch(/scalar\.md.*front matter must be a mapping/i);
  expect(result.output).toMatch(/loose\.md.*JSON/);
  expect(result.output).toMatch(/invalid\.md.*flow sequence/i);
  expect(result.output).toMatch(/unfinished\.html\(1,1\).*Missing closing/);
}, 15000);

let diagnostics = null;
beforeAll(() => {
  diagnostics = checkContent({
    "src/pages/button.md": `---
blocks:
  - type: hero
    content: Welcome
    buttons:
      - text: Contact us
        hreff: /contact/
---`,
    "src/snippets/panel.md":
      "---\r\nblocks:\r\n  - type: hero\r\n    content: Welcome\r\n    daark: false\r\n---",
    "src/pages/mixed.md": `---
blocks:
  - type: markdown
    content: '{{ site.badfield }}'
    compact: 'true'
---`,
    "src/names.yml": `blocks:
  - type: heerro
  - type: markdown
  - content: Oops`,
    "src/form.yaml": `- type: contact-form
  fields:
    - label: Notes
      rows: '6'
    - label: Choose
      options: [A, 2]`,
    "src/nested.yaml": `blocks:
  - type: cta
    content: Here
    button: { text: Next }`,
    "src/list.yml": `blocks:
  - type: hero
    content: Hello
    buttons: { text: Go, href: / }`,
    "src/shape.yml": "blocks: { type: hero, content: Welcome }",
    "src/null-field.yml": "blocks: [{ type: markdown, content: null }]",
    "src/alias.yml": `details: &details
  contnet: Example
override:blocks:
  - type: markdown
    content: Real
    <<: *details`,
    "src/stats.yml": `blocks:
  - type: stats
    items:
      - invalid
      - '3|Pages|Ignored'
      - '3|  '`,
    "src/pages/cascade.md": `---
override:blocks:
  - content: '{{ site.badd }}'
override:permalink: /{{ site.nmae }}/
override:eleventyComputed:
  message: '{{ pageLanguage.labl }}'
---`,
    "src/pages/indexed.md": `---
groups: [{ title: [Before], label: Label }]
other: [{ label: Old }]
eleventyComputed:
  "groups[0].title": After
  other: [{ caption: New }]
---
{{ groups.first.title | join: ", " }}
{{ other.first.label }}`,
    "src/pages/alias.md": `---
entries: [{ title: New }]
current: { stale: Old }
pagination: { data: entries, size: 1, alias: current }
---
{{ current.stale }}`,
    "src/pages/own.md": `---
"summary.heading": [A, B]
eleventyComputed:
  "summary.heading": Hello
---
{{ summary.heading }}
{{ ['summary.heading'] | join: ", " }}`,
    "src/pages/self.md": `---
categories: [A, B]
eleventyComputed:
  categories: '{{ categories | join: ", " }}'
  "summary['heading']": '{{ categories | join: ", " }}'
---
{{ categories | join: ", " }}
{{ summary.heading.missing }}`,
    "src/pages/merged.md": `---
defaults: &defaults
  pagination: { data: collections.docsReferences, size: 1, alias: doc }
  permalink: /{{ doc.slg }}/
  eleventyComputed:
    label: '{{ site.nam }}'
  blocks:
    - content: '{{ pageLanguage.missing }}'
<<: *defaults
---`,
    "src/pages/paged.md": `---
pagination:
  data: collections.docsReferences
  alias: doc
  size: 1
permalink: /{{ doc.categry }}/{{ doc.slug }}/
eleventyComputed:
  nav:
    titles: ['{{ doc.nmae }}']
---
# {{ doc.slugg }}
{{ nav.titels }}
{{ pagination.items.first.unknown }}`,
    "src/pages/missing.md":
      "---\npagination:\n  data: collections.nonexistent\n  size: 1\n---",
    "src/pages/group.md":
      "---\npagination: { data: collections.news, size: 3, alias: posts }\n---\n{{ posts.url }}",
    "src/pages/literal.md":
      "\uFEFF---\r\nblocks:\r\n  - items:\r\n      - answer: |-\r\n          Intro\r\n          {{ site.nmae }}\r\n---\r\n{{ site.nmae }}",
    "src/pages/editor.md": `---
blocks:
  - content: >-
      {% capture field %}form/field.html{% endcapture %}
      {% include field, id: 'bg',
      lable: 'Background' %}
  - content: '{{ field }}'
---
{{ field }}`,
    "src/pages/json.md": '---json\n{"permalink": "/{{ site.typo }}/"}\n---',
    "src/blocks.yml": "- type: markdown\n  content: '{{ site.typo }}'",
    "src/content.yml": `blocks:
  - content: 'It''s {{ site.typo }}'
  - content: "line\\n{{ site.typo }}"
  - content: "\\U0001F600 {{ site.typo }}"
  - content: "{{ site.\\u0074ypo }}"`,
    "src/content.yaml": `example: &value "{{ site.typo }}"
blocks: [{ content: *value }]`,
    "src/pages/alias-typo.md": `---
entries: [{ title: Plain }, { title: Linked, href: /target/ }]
pagination: { data: entries, size: 1, alias: current }
---
{{ current.hreff }}`,
    "src/pages/nested-typos.md": `---
links: [{ details: { title: Plain } }, { details: { title: Linked, href: /target/ } }]
---
{% for link in links %}{{ link.details.hreff }}{% endfor %}
{{ links[0].details.href }}`,
    "src/pages/typos.md": `---
links: [{ title: Plain }, { title: Linked, href: /target/ }]
---
{% for link in links %}{{ link.hreff }}{% endfor %}
{{ links[0].href }}
{{ links | map: 'hreff' }}
{{ links | plus: 1 }}`,
    "src/pages/computed-type-error.md": `---
eleventyComputed:
  blocks:
    - { type: '{{ site.badTypeField }}', content: Hello }
    - { type: markdwn, content: Hello }
---`,
    "src/pages/computed-stats-error.md": `---
eleventyComputed:
  blocks:
    - type: stats
      items:
        - "{{ site.badStat | upcase }}"
        - "3|Pages|Extra"
---`,
    "src/pages/authored-stats.md": `---
blocks:
  - type: stats
    items:
      - &item "{{ '2|Pages' | upcase }}"
      - Old
eleventyComputed:
  blocks[0].items[1]: *item
---`,
    "src/pages/computed-schema.md": `---
blocks: [{ type: markdown, content: Original }]
eleventyComputed:
  blocks: [{ type: markdown, content: true }]
---`,
    "src/pages/replacement-blocks.md": `---
blocks: [{ type: markdown, content: Old }]
eleventyComputed:
  blocks: [{ type: markdown, content: '{{ site.newBadField }}' }]
---`,
    "src/pages/other-field.md": `---
blocks: [{ type: hero, content: Old, image_alt: '{{ site.badSibling }}' }]
eleventyComputed:
  blocks[0].content: Updated
---`,
    "src/pages/replacement.md": `---
permalink: /discarded/
eleventyComputed:
  permalink: '/{{ site.wrongUrl }}/'
---`,
    "src/snippets/metadata.md": `---
extra: { label: Example }
eleventyComputed: { heading: Banner }
blocks:
  - type: markdown
    content: '{{ extra.label }} {{ heading }} {{ site.name }}'
---`,
    "src/snippets/form.md":
      "---\nblocks: [{ content: '{{ pageLanguage.labl }}' }]\n---",
    "src/pages/filters.md":
      '{{ site.name | slugify }}\n{{ site.name | renderContent: "liquid" }}',
  });
}, 15000);

test.each([
  ["misspelled nested key", /button\.md\(7,9\).*'hreff'/],
  ["unknown block field", /panel\.md\(5,5\).*'daark'/],
  ["quoted boolean", /mixed\.md\(5,5\).*not assignable/],
  ["Liquid alongside a bad block", /mixed\.md\(4,\d+\).*'badfield'/],
  ["unknown block type", /names\.yml\(2,\d+\).*heerro/],
  ["missing required field", /names\.yml\(3,5\).*content.*missing/],
  ["missing discriminator", /names\.yml\(4,5\).*'type'.*missing/],
  ["nested number", /form\.yaml\(4,7\).*not assignable/],
  ["primitive list element", /form\.yaml\(6,20\).*not assignable/],
  ["missing nested field", /nested\.yaml\(4,5\).*href.*missing/],
  ["object instead of list", /list\.yml\(4,\d+\).*'text'/],
  ["non-array blocks", /shape\.yml\(1,\d+\).*'type'/],
  ["null required field", /null-field\.yml\(1,\d+\).*'null'.*not assignable/],
  ["merged field at its anchor", /alias\.yml\(2,3\).*'contnet'/],
  ["stat without a delimiter", /stats\.yml\(4,9\).*not assignable/],
  ["stat with extra fields", /stats\.yml\(5,9\).*not assignable/],
  ["stat with a blank label", /stats\.yml\(6,9\).*not assignable/],
  ["override block", /cascade\.md\(3,\d+\).*'badd'/],
  ["override permalink", /cascade\.md\(4,\d+\).*'nmae'/],
  ["override computed value", /cascade\.md\(6,\d+\).*'labl'/],
  ["updated array element", /indexed\.md\(8,\d+\).*not assignable/],
  ["whole array replacement", /indexed\.md\(9,\d+\).*'label'/],
  ["replaced pagination leaf", /alias\.md\(6,\d+\).*'stale'/],
  ["no fabricated nested key", /own\.md\(6,\d+\).*'summary'/],
  ["literal key consumer", /own\.md\(7,\d+\).*not assignable/],
  [
    "computed output in another definition",
    /self\.md\(5,\d+\).*not assignable/,
  ],
  ["computed output in the body", /self\.md\(7,\d+\).*not assignable/],
  ["bracket-form output type", /self\.md\(8,\d+\).*'missing'.*string/i],
  [
    "merged permalink and pagination",
    /merged\.md\(4,22\).*'slg'.*DocReference/,
  ],
  ["merged computed field", /merged\.md\(6,21\).*'nam'/],
  ["merged block", /merged\.md\(8,33\).*'missing'/],
  ["permalink alias", /paged\.md\(6,20\).*'categry'/],
  ["nested computed string", /paged\.md\(9,22\).*'nmae'/],
  ["Markdown body", /paged\.md\(11,10\).*'slugg'/],
  ["computed output", /paged\.md\(12,8\).*'titels'/],
  ["pagination item", /paged\.md\(13,27\).*'unknown'/],
  ["invalid pagination source", /missing\.md\(3,9\).*not assignable/],
  ["multi-item alias", /group\.md\(4,10\).*'url'/],
  ["nested CRLF literal", /literal\.md\(6,19\).*'nmae'/],
  ["body after the same expression", /literal\.md\(8,9\).*'nmae'/],
  ["folded include argument", /editor\.md\(6,7\).*'lable'/],
  ["capture leaking to a sibling", /editor\.md\(7,18\).*'field'/],
  ["capture leaking to the body", /editor\.md\(9,4\).*'field'/],
  ["JSON permalink", /json\.md\(2,25\).*'typo'/],
  ["standalone block list", /blocks\.yml\(2,21\).*'typo'/],
  ["doubled quote", /content\.yml\(2,29\).*'typo'/],
  ["escaped newline", /content\.yml\(3,29\).*'typo'/],
  ["escaped Unicode prefix", /content\.yml\(4,34\).*'typo'/],
  ["escape in property name", /content\.yml\(5,23\).*'typo'/],
  ["aliased scalar", /content\.yaml\(1,26\).*'typo'/],
  ["snippet block", /form\.md\(2,\d+\).*'labl'/],
  ["absent on every alias", /alias-typo\.md\(5,\d+\).*'hreff'/],
  ["unknown nested key", /nested-typos\.md\(4,\d+\).*'hreff'/],
  ["absent on the indexed object", /nested-typos\.md\(5,\d+\).*'href'/],
  ["absent on every row", /typos\.md\(4,\d+\).*'hreff'/],
  ["absent at an exact index", /typos\.md\(5,\d+\).*'href'/],
  ["unknown map key", /typos\.md\(6,\d+\).*hreff/],
  ["list in arithmetic", /typos\.md\(7,\d+\).*not assignable/],
  ["replacement permalink", /replacement\.md\(4,\d+\).*wrongUrl/],
  [
    "dynamic block type expression",
    /computed-type-error\.md\(4,\d+\).*badTypeField/,
  ],
  ["literal computed block type", /computed-type-error\.md\(5,\d+\).*markdwn/],
  ["computed stat expression", /computed-stats-error\.md\(6,\d+\).*badStat/],
  ["literal computed stat", /computed-stats-error\.md\(7,11\).*not assignable/],
  ["unmodified authored stat", /authored-stats\.md\(5,\d+\).*not assignable/],
  ["computed block shape", /computed-schema\.md\(4,\d+\).*not assignable/],
  ["replacement block", /replacement-blocks\.md\(4,\d+\).*newBadField/],
  ["untouched block sibling", /other-field\.md\(2,\d+\).*badSibling/],
  ["snippet-only metadata", /metadata\.md\(6,\d+\).*'extra'/],
  ["snippet-only computed key", /metadata\.md\(6,\d+\).*'heading'/],
  ["removed slug filter", /filters\.md\(1,\d+\).*'slugify'/],
  ["unsupported render language", /filters\.md\(2,\d+\).*not assignable/],
])("locates %s at its authored position", (_, diagnostic) => {
  expect(diagnostics.status).not.toBe(0);
  expect(diagnostics.output).toMatch(diagnostic);
});
