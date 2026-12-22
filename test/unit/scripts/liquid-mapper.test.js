import { beforeAll, expect, test } from "vitest";
import { checkMappedFiles } from "#test/test-utils/check-mapped-files.js";

// One real compiler invocation per project, not one per diagnostic. Loading the
// project types and starting the mapper can exceed Vitest's normal 1.5s limit.
const checkBlocks = (templates) =>
  checkMappedFiles(
    Object.fromEntries(
      Object.entries(templates).map(([file, content]) => [
        `src/_includes/design-system/${file}.html`,
        content,
      ]),
    ),
    { checkJs: false },
    {
      "src/_includes/design-system/hero-content.html": "{{ block.content }}",
      "src/_includes/design-system/button.html":
        "<a href='{{ href }}'>{{ text }}</a>",
    },
  );

test("checks the narrowed split variant through a filter and nested loop", () => {
  const result = checkBlocks({
    split: `{% case block.type %}{% when "split-icon-links" %}
      {% assign links = block.figure_items | slice: 0, 3 %}
      {% for link in links %}{% if link.url %}{{ link.text }}{% endif %}
      {% unless forloop.last %}{{ links.first.text }}{% endunless %}{% endfor %}
      {% endcase %}`,
    "blocks/hero": `{% comment %}{{ block.bad }}{% endcomment %}
      {% if block.image %}{% assign name = block.image %}{% endif %}
      {{ name | renderContent: "md" }}
      {% if block.image %}{% image block.image, block.image_alt %}{% endif %}
      {% if block.buttons.size > 0 %}{{ block.buttons[0].text }}{% endif %}
      {% assign button = block.buttons | first %}{{ button.text }}
      {% assign final = block.buttons | last %}{{ final.href }}
      {% assign hero = block %}
      {% for block in block.buttons %}
        {% assign block = hero %}{{ block.href }}
      {% endfor %}
      {% include "design-system/hero-content.html", block: block %}`,
    "blocks/cta": `{% assign key = "text" %}
      {% if block.button %}
        {{ block.button[key] | renderContent: "md" }}
        {% assign block = block.button %}{{ block.href }}
      {% endif %}`,
    "blocks/markdown": "{{ block.compact | default: true, allow_false: true }}",
    "blocks/faqs": `{% for faq in block.items %}{% if faq.question and faq.answer %}
      {{ faq.answer | renderContent: "md" }}{% endif %}
      {% if faq.answer != blank %}{{ faq.answer | renderContent: "md" }}{% endif %}
      {% unless blank == faq.answer %}{{ faq.answer | renderContent: "md" }}{% endunless %}
      {% endfor %}`,
    "blocks/include": "{% include block.file %}",
    "blocks/features": `{% for item in block.items %}
      {% assign last_item = item %}{% capture label %}{{ item.name }}{% endcapture %}
      {% endfor %}{{ last_item.name }} {{ label | upcase }}
      {% for item in block.items offset: continue %}{{ item.name }}{% endfor %}
      {{ block.items["first"].name }} {{ block.items['last'].name }}
      {{ block.items["size"] }} {{ block.size }} {{ "Story" | renderContent: "md" }}`,
  });
  expect(result.status, result.output).toBe(0);
}, 15000);

test("the non-strict project preserves gallery item keys", () => {
  const result = checkMappedFiles(
    {
      "src/_includes/design-system/blocks/gallery.html":
        '{{ block.items | map: "image" }}\n{{ block.items | map: "imgae" }}',
    },
    { checkJs: false, strict: false },
  );
  expect(result.output.trim().split(/\r?\n/)).toEqual([
    expect.stringMatching(/gallery\.html\(2,\d+\).*imgae/),
  ]);
}, 15000);

// Syntax errors stop tsc before semantic checking, so keep these separate.
test("reports Liquid parse failures on the offending tags", () => {
  const errors = checkBlocks({
    "blocks/html": "{% imag block.content %}",
    "blocks/faqs": "{% if block.items %}",
  });
  expect(errors.status).not.toBe(0);
  expect(errors.output).toMatch(/html\.html\(1,1\).*imag/);
  expect(errors.output).toMatch(/faqs\.html\(1,1\).*not closed/);
}, 15000);

let result = null;
beforeAll(() => {
  result = checkBlocks({
    "blocks/features": `{% for item in block.items %}
  {{ item.title }}
  {{ item.descripton | renderContent: "md" }}
{% endfor %}`,
    "blocks/hero": `{{ "café" }} {{ block.layuot }}
{% if config.currnecy %}{{ site.nmae }}{% endif %}
{% image block.image_alt, block.bad_alt %}
{% assign first_button = block.buttons | first %}{{ first_button.hreff }}
{% if block.buttons.size > 0 %}{{ block.buttons[0].texxt }}{% endif %}`,
    "blocks/gallery": `{% assign pictures = block.items | slice: 0, 2 %}
{% for pic in pictures %}{{ pic.captino }}{% assign last_pic = pic %}{% endfor %}
{{ last_pic.captino }}
{{ pic.caption }} {{ forloop.index }}`,
    "blocks/markdown": `{{ block.content | renderContnet: "md" }}
{{ block.content | renderContent: 42 }}
{{ block.content | renderContent }}
{{ block.content | renderContent: "html" }}
{{ block.content | renderContent: "liquid" }}
{{ block.content | renderContent: "liquid,md" }}
{{ block.compact | default: true, allow_false: "yes" }}
{% assign both = block.content and block.content %}{{ both | renderContent: "md" }}
{% assign either = block.content or block.content %}{{ either | renderContent: "md" }}`,
    "blocks/faqs": `{% for faq in block.items %}{{ faq.answer | renderContent: "md" }}
{% if faq.answer != empty %}{{ faq.answer | renderContent: "md" }}{% endif %}
{% if faq.answer == blank %}{{ faq.answer | renderContent: "md" }}{% endif %}{% endfor %}`,
    "blocks/stats": `{{ block.items['first'].tyop }}
{% for item in block.items offset: contnue %}{{ item }}{% endfor %}`,
    "blocks/cta": `{% include "design-system/button.html", text: "a", href: "/", variant: "primary", typo: true %}
{% assign key = "text" %}{{ block.button[key] | renderContent: "md" }}
{% if block.button %}{% assign block = block.button %}
{{ block.content }}
{% include "design-system/blocks/markdown.html" %}{% endif %}`,
    "blocks/image-background": `{% image 123, "alt" %}`,
    "blocks/include": "{% include block.flie %}",
    split: `{% case block.type %}{% when "split-image" %}{{ block.figure_html }}{% endcase %}`,
  });
}, 15000);

test.each([
  ["loop field", /features\.html\(2,11\).*'title'/],
  ["filtered loop field", /features\.html\(3,11\).*'descripton'/],
  ["block field after multibyte text", /hero\.html\(1,23\).*'layuot'/],
  ["configuration in a condition", /hero\.html\(2,14\).*'currnecy'/],
  ["site property", /hero\.html\(2,33\).*'nmae'/],
  ["shortcode property", /hero\.html\(3,33\).*'bad_alt'/],
  ["optional list element", /hero\.html\(4,\d+\).*'hreff'/],
  ["index zero after a size guard", /hero\.html\(5,\d+\).*'texxt'/],
  ["nonboolean allow_false", /markdown\.html\(7,\d+\).*boolean/],
  ["assigned and sliced list", /gallery\.html\(2,\d+\).*'captino'/],
  ["field on an assignment after a loop", /gallery\.html\(3,13\).*'captino'/],
  ["out-of-scope loop item", /gallery\.html\(4,4\).*'pic'/],
  ["out-of-scope loop metadata", /gallery\.html\(4,22\).*'forloop'/],
  ["unknown filter", /markdown\.html\(1,20\).*renderContnet/],
  ["filter argument", /markdown\.html\(2,35\).*not assignable/],
  ["missing render language", /markdown\.html\(3,\d+\).*Expected 2 arguments/],
  ["HTML render language", /markdown\.html\(4,\d+\).*not assignable/],
  ["Liquid render language", /markdown\.html\(5,\d+\).*not assignable/],
  ["compound render language", /markdown\.html\(6,\d+\).*not assignable/],
  ["and result as markdown", /markdown\.html\(8,\d+\).*boolean/],
  ["or result as markdown", /markdown\.html\(9,\d+\).*boolean/],
  ["optional FAQ answer as markdown", /faqs\.html\(1,\d+\).*undefined/],
  ["empty does not exclude nil", /faqs\.html\(2,\d+\).*undefined/],
  ["blank includes nil", /faqs\.html\(3,\d+\).*undefined/],
  ["quoted first property", /stats\.html\(1,\d+\).*'tyop'/],
  ["unknown offset", /stats\.html\(2,\d+\).*'contnue'/],
  ["include argument", /cta\.html\(1,\d+\).*'typo'/],
  ["dynamic key on an optional button", /cta\.html\(2,\d+\).*undefined/],
  ["field on a reassigned block", /cta\.html\(4,\d+\).*'content'/],
  [
    "reassigned block inherited by an include",
    /cta\.html\(5,\d+\).*not assignable/,
  ],
  ["shortcode argument", /image-background\.html\(1,10\).*not assignable/],
  ["dynamic include path", /include\.html\(1,\d+\).*'flie'/],
  ["wrong split variant", /split\.html\(1,\d+\).*'figure_html'/],
])("reports %s at the original Liquid source location", (_, diagnostic) => {
  expect(result.status).not.toBe(0);
  expect(result.output).toMatch(diagnostic);
});
