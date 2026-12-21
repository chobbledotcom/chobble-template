import { describe, expect, test } from "vitest";
import { pageWithBlocks, useSharedSite } from "#test/test-site-factory.js";

const LINKS = [
  { icon: "&#9733;", text: "First", url: "/first/" },
  { icon: "&#9733;", text: "Second" },
];

const FAQS = [
  { question: "Is it free?", answer: "**Yes**, always." },
  { question: "Who runs it?" },
];

// Each block under test renders on its own page within one shared site, so
// the build runs once while each test inspects its own page.
const getSite = useSharedSite({
  config: {
    content_align: "center",
    footer_tagline: "Plain static sites.",
    footer_legal: "Example CIC.",
    footer_columns: [
      {
        heading: "Product",
        links: [{ text: "Features", href: "/features/" }],
      },
      {
        heading: "Docs",
        links: [{ text: "FAQs", href: "/faqs/" }],
      },
    ],
  },
  files: [
    pageWithBlocks("features", [
      {
        type: "features",
        items: [{ name: "Alpha" }, { name: "Beta" }],
      },
    ]),
    pageWithBlocks("features-variants", [
      {
        type: "features",
        style: "list",
        items: [{ name: "One" }, { name: "Two" }],
      },
      {
        type: "features",
        style: "cards",
        columns: "2",
        items: [{ name: "Left" }, { name: "Right" }],
      },
    ]),
    pageWithBlocks("stats", [
      {
        type: "stats",
        items: [{ value: "99%", label: "Uptime" }, "24/7|Support"],
      },
      {
        type: "stats",
        style: "inline",
        items: [{ value: "0", label: "Servers" }],
      },
    ]),
    pageWithBlocks("icon-links", [{ type: "icon-links", items: LINKS }]),
    pageWithBlocks("split-icon-links", [
      {
        type: "split-icon-links",
        content: "## Links",
        reverse: true,
        ratio: "2:3",
        figure_items: LINKS,
      },
    ]),
    pageWithBlocks("cta", [
      {
        type: "cta",
        content: "## Go",
        button: { text: "Go", href: "/go/" },
      },
      {
        type: "cta",
        style: "inline",
        content: "## Quiet CTA",
        button: { text: "Read", href: "/read/" },
      },
    ]),
    pageWithBlocks("code", [
      {
        type: "code-block",
        filename: "site.json",
        language: "json",
        code: '{"name":"Demo"}',
      },
    ]),
    pageWithBlocks("pull-quote", [
      {
        type: "pull-quote",
        quote: "Built in **seconds**.",
        attribution: "Alex",
        role: "Editor",
        source_url: "https://example.com/review",
      },
    ]),
    pageWithBlocks("key-values", [
      {
        type: "key-values",
        intro_content: "## Specs",
        items: [
          { key: "Price", value: "**£50**/year" },
          { key: "Licence", value: "MIT" },
        ],
      },
    ]),
    pageWithBlocks("snippet", [{ type: "snippet", reference: "promo" }]),
    pageWithBlocks("faqs", [{ type: "faqs", items: FAQS }]),
    pageWithBlocks("faqs-collapsible", [
      { type: "faqs", collapsible: true, items: FAQS },
    ]),
    {
      path: "snippets/promo.md",
      frontmatter: {
        name: "Promo",
        blocks: [{ type: "callout", content: "From the {{ name }} page" }],
      },
    },
  ],
});

const textsOf = (doc, selector) =>
  [...doc.querySelectorAll(selector)].map((node) => node.textContent.trim());

describe("item-list blocks", () => {
  test("features renders each authored item without scroll-reveal attributes", async () => {
    const doc = await getSite().getDoc("features/index.html");
    expect(textsOf(doc, ".features .feature h3")).toEqual(["Alpha", "Beta"]);
    expect(doc.querySelectorAll("[data-reveal]")).toHaveLength(0);
  });

  test("features supports list, cards, and explicit column counts", async () => {
    const doc = await getSite().getDoc("features-variants/index.html");
    expect(doc.querySelector("ul.features.features--list")).not.toBeNull();
    expect(
      doc.querySelector("ul.features.features--cards.features--cols-2"),
    ).not.toBeNull();
  });

  test("stats renders ledger default and inline style for object and pipe items", async () => {
    const doc = await getSite().getDoc("stats/index.html");
    const lists = doc.querySelectorAll("dl.stats");
    expect(lists[0].classList.contains("stats--ledger")).toBe(true);
    expect(textsOf(lists[0], "dt")).toEqual(["Uptime", "Support"]);
    expect(textsOf(lists[0], "dd")).toEqual(["99%", "24/7"]);
    expect(lists[1].classList.contains("stats--inline")).toBe(true);
  });

  test("icon-links renders standalone and embedded inside split without data-reveal", async () => {
    const standalone = await getSite().getDoc("icon-links/index.html");
    expect(textsOf(standalone, ".icon-links__text")).toEqual([
      "First",
      "Second",
    ]);
    expect(standalone.querySelectorAll("[data-reveal]")).toHaveLength(0);

    const embedded = await getSite().getDoc("split-icon-links/index.html");
    expect(textsOf(embedded, "figure .icon-links__text")).toEqual([
      "First",
      "Second",
    ]);
  });
});

describe("layout options and new structural blocks", () => {
  test("split applies reverse and ratio modifier classes without data-reveal", async () => {
    const doc = await getSite().getDoc("split-icon-links/index.html");
    const split = doc.querySelector(".split");
    expect(split.classList.contains("split--reverse")).toBe(true);
    expect(split.classList.contains("split--ratio-2-3")).toBe(true);
    expect(doc.querySelectorAll("[data-reveal]")).toHaveLength(0);
  });

  test("CTA renders band default, inline variant, and default button styling", async () => {
    const doc = await getSite().getDoc("cta/index.html");
    const ctas = doc.querySelectorAll("aside.cta");
    expect(ctas[0].classList.contains("cta--band")).toBe(true);
    expect(ctas[0].querySelector("a.btn").className).toBe(
      "btn btn--secondary btn--lg",
    );
    expect(ctas[1].classList.contains("cta--inline")).toBe(true);
  });

  test("code-block renders filename and language bar without macOS traffic-light dots", async () => {
    const doc = await getSite().getDoc("code/index.html");
    const toolbar = doc.querySelector(".code-block-toolbar");
    expect(toolbar.querySelector(".dots")).toBeNull();
    expect(toolbar.textContent).toContain("site.json");
    expect(toolbar.querySelector(".code-block-lang").textContent).toBe("json");
  });

  test("pull-quote renders markdown quote, linked attribution, and role", async () => {
    const doc = await getSite().getDoc("pull-quote/index.html");
    const figure = doc.querySelector("figure.pull-quote");
    expect(figure.querySelector("blockquote strong").textContent).toBe(
      "seconds",
    );
    const author = figure.querySelector("a.pull-quote__author");
    expect(author.textContent).toBe("Alex");
    expect(author.getAttribute("href")).toBe("https://example.com/review");
    expect(figure.querySelector(".pull-quote__role").textContent).toBe(
      "Editor",
    );
  });

  test("key-values renders ruled rows with markdown details", async () => {
    const doc = await getSite().getDoc("key-values/index.html");
    expect(textsOf(doc, ".key-values dt")).toEqual(["Price", "Licence"]);
    expect(doc.querySelector(".key-values dd strong").textContent).toBe("£50");
  });

  test("site config applies content_align body class and multi-column footer", async () => {
    const doc = await getSite().getDoc("features/index.html");
    expect(doc.body.classList.contains("align-center")).toBe(true);
    const footer = doc.querySelector("footer.footer--columns");
    expect(footer).not.toBeNull();
    expect(footer.querySelector(".footer-brand").textContent).toContain(
      "Plain static sites.",
    );
    expect(textsOf(footer, ".footer-nav h2")).toEqual(["Product", "Docs"]);
    expect(footer.querySelector(".footer-legal").textContent).toContain(
      "Example CIC.",
    );
  });

  test("snippet blocks are default-filled and resolve Liquid against the page", async () => {
    const doc = await getSite().getDoc("snippet/index.html");
    const callout = doc.querySelector("aside.callout");
    expect(callout.className).toBe("callout callout--info");
    expect(callout.textContent).toContain("From the snippet page");
  });
});

describe("faqs", () => {
  test("renders a definition list by default", async () => {
    const doc = await getSite().getDoc("faqs/index.html");
    expect(textsOf(doc, ".faqs dt")).toEqual(["Is it free?", "Who runs it?"]);
    expect(doc.querySelector(".faqs dd strong").textContent).toBe("Yes");
    expect(textsOf(doc, ".faqs dd")).toEqual(["Yes, always.", ""]);
    expect(doc.querySelector(".faqs details")).toBeNull();
  });

  test("collapsible renders a closed accordion row per question", async () => {
    const doc = await getSite().getDoc("faqs-collapsible/index.html");
    const items = [...doc.querySelectorAll(".faqs--collapsible > details")];
    expect(items.map((item) => item.open)).toEqual([false, false]);
    expect(textsOf(doc, ".faqs__answer")).toEqual(["Yes, always.", ""]);
    expect(textsOf(doc, ".faqs__item > summary")).toEqual([
      "Is it free?",
      "Who runs it?",
    ]);
    expect(
      items[0].querySelector(".faqs__answer.prose strong").textContent,
    ).toBe("Yes");
  });
});
