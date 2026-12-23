import { beforeAll, expect, test } from "vitest";
import { checkMappedFiles } from "#test/test-utils/check-mapped-files.js";

// Compile fixtures together to exercise the actual project mapper without
// starting a TypeScript process per assertion.
const checkContext = (files) =>
  checkMappedFiles(
    files,
    { checkJs: false },
    {
      ".eleventy.js": `export default (config) => {
        config.addCollection("news", () => []);
      };`,
      "src/_includes/hashtag-text.html": "<span>{{ text }}</span>",
      "src/_includes/form/scoped-field.html": "<label>{{ label }}</label>",
      "src/_includes/list-item-link.html": "<a href='{{ item.url }}'>Link</a>",
      "src/_includes/redirect-page.html":
        "<a href='{{ redirect_url }}'>Next</a>",
    },
  );

test("passes assigned and loop variables into includes, allowing explicit overrides", () => {
  const result = checkContext({
    "src/_includes/items.html": `{% for item in items %}
      {% include 'list-item.html' %}
      {% assign label = item.data.name %}
      {% include 'hashtag-text.html', text: label %}
      {% endfor %}`,
    "src/_includes/list-item.html": `{{ item.data.name }} {% include 'list-item-link.html' %}`,
    "src/_includes/form/scoped-colors.html": `{% capture input %}form/scoped-field.html{% endcapture %}
      {% include input, id: 'bg', label: 'Background' %}`,
    "src/utils/extra.liquid": `---\nformat: '%Y'\n---\n{{ page.date | date: format }}
      {% if production %}{{ page.url | url }}{% endif %}
      {% assign dates = page.inputPath | gitDates: collections.all %}`,
    "src/utils/redirects.html": `{% assign redirect_url = redirect.to %}{% include 'redirect-page.html' %}`,
    "src/_layouts/base.html":
      "{% for social in site.socials %}{{ social[0] | socialIcon }}{% endfor %}",
  });
  expect(result.status, result.output).toBe(0);
}, 15000);

let errors = null;
beforeAll(() => {
  errors = checkContext({
    "src/_layouts/base.html": `{{ socialMeta.titel }}\n{% include 'list-item.html' %}`,
    "src/_includes/list-item.html": "{{ item.data.subtitlle }}",
    "src/_includes/navigation-items.html":
      "{% for entry in entries %}{{ entry.children.first.titel }}{% endfor %}",
    "src/_includes/form/field.html":
      "{% for choice in options %}{{ choice.lable }}{% endfor %}",
    "src/_includes/design-system/hero-content.html":
      "{{ block.buttons.first.lnik }}",
    "src/_includes/search-box.html": `{% include 'hashtag-text.html', text: 3 %}
      {% assign partial = 'hashtag-text.html' %}
      {% include partial, txet: 'Search' %}`,
    "src/_includes/form/scoped-colors.html": `{% capture input %}form/scoped-field.html{% endcapture %}
      {% include input, id: 'bg', lable: 'Background' %}`,
    "src/utils/feed.liquid": `---\natomDate: '%Y'\n---\n{% for post in collections.news %}\n{{ post.data.titel }}\n{% endfor %}`,
    "src/utils/redirects.html": "{{ redirect.destinaton }}",
    "src/more/new.liquid": "{{ site.nmae | escape }}",
    "src/more/new.html": `{{ page.url | htmlBaseUrl: 42 }}
      {{ page.url | url: "/extra/" }}
      {{ eleventy.generator }}`,
  });
}, 15000);

test.each([
  ["layout metadata", /base\.html\(1,\d+\).*'titel'/],
  [
    "missing inherited item",
    /base\.html\(2,\d+\)[\s\S]*Property 'item' is missing/,
  ],
  ["inherited item property", /list-item\.html\(1,\d+\).*'subtitlle'/],
  ["recursive menu entry", /navigation-items\.html.*'titel'/],
  ["theme editor option", /field\.html.*'lable'/],
  ["shared block field", /hero-content\.html.*'lnik'/],
  ["wrong explicit argument type", /search-box\.html\(1,\d+\).*not assignable/],
  ["assigned include parameter", /search-box\.html\(3,\d+\).*'txet'/],
  ["captured include parameter", /scoped-colors\.html\(2,\d+\).*'lable'/],
  ["feed field after front matter", /feed\.liquid\(5,14\).*'titel'/],
  ["redirect alias", /redirects\.html.*'destinaton'/],
  ["new Liquid page", /new\.liquid.*'nmae'/],
  ["new HTML page", /new\.html\(1,\d+\).*not assignable/],
  ["extra URL prefix", /new\.html\(2,\d+\).*Expected 1 argument/],
  ["removed engine metadata", /new\.html\(3,\d+\).*'eleventy'/],
])("reports %s in the original template", (_, message) => {
  expect(errors.status).not.toBe(0);
  expect(errors.output).toMatch(message);
});
