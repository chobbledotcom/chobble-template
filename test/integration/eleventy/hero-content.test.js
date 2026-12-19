import { describe, expect, test } from "vitest";
import { pageWithBlocks, useSharedSite } from "#test/test-site-factory.js";

const BUTTONS = [
  { text: "Primary Action", href: "/go/" },
  { text: "Ghost Action", href: "/other/", variant: "ghost", size: "lg" },
];

/** Class names of an element's children, for asserting render order */
const childClasses = (el) => [...el.children].map((child) => child.className);

const imageBackground = (overlay) => ({
  type: "image-background",
  image: "src/images/party.jpg",
  ...overlay,
});

// Each block under test renders on its own page within a single shared site.
// Building once (instead of once per test) avoids spawning a full Eleventy
// build per case; each test still inspects its own page in isolation.
const getSite = useSharedSite({
  images: ["party.jpg"],
  files: [
    pageWithBlocks("hero", [
      {
        type: "hero",
        content: "# Big Heading\n\nLead paragraph text.",
        buttons: BUTTONS,
      },
    ]),
    pageWithBlocks("hero-compact", [
      {
        type: "hero",
        layout: "compact",
        align: "center",
        content: "# Inner Page\n\nShort summary.",
      },
    ]),
    pageWithBlocks("hero-split", [
      {
        type: "hero",
        layout: "split",
        image: "party.jpg",
        image_alt: "Festival crowd",
        content: "# Split Hero\n\nCopy beside an image.",
        buttons: BUTTONS,
      },
      imageBackground({}),
    ]),
    pageWithBlocks("overlay-markdown", [
      imageBackground({ content: "## Overlay Heading" }),
    ]),
    pageWithBlocks("overlay-buttons", [
      imageBackground({
        content: "## Overlay Heading",
        buttons: BUTTONS,
      }),
    ]),
    pageWithBlocks("overlay-media-only", [imageBackground({})]),
    pageWithBlocks("repeated-snippet", [
      { type: "snippet", reference: "banner" },
      { type: "snippet", reference: "banner" },
    ]),
    {
      path: "snippets/banner.md",
      frontmatter: {
        name: "Banner",
        blocks: [imageBackground({ image_alt: "Banner" })],
      },
    },
    {
      path: "snippets/footer-content.md",
      frontmatter: {
        name: "Footer",
        blocks: [imageBackground({ image_alt: "Footer" })],
      },
    },
    {
      // Page-level `text`/`href`/`variant` data must not leak into the
      // button partial and override each hero button's own fields.
      path: "pages/hero-leak.md",
      frontmatter: {
        name: "hero-leak",
        permalink: "/hero-leak/",
        text: "LEAKED",
        href: "/leaked/",
        variant: "danger",
        blocks: [{ type: "hero", content: "# Heading", buttons: BUTTONS }],
      },
    },
  ],
});

describe("hero block", () => {
  test("renders prose-wrapped markdown content then buttons inside hero__inner", async () => {
    const doc = await getSite().getDoc("hero/index.html");
    const header = doc.querySelector("header.hero");
    expect(header).not.toBeNull();
    expect(header.querySelector(".badge")).toBeNull();

    const inner = header.querySelector(".hero__inner");
    const prose = inner.querySelector(".prose");
    expect(prose.querySelector("h1").textContent).toBe("Big Heading");
    expect(prose.textContent).toContain("Lead paragraph text.");

    expect(childClasses(inner)).toEqual(["prose", "actions"]);

    const buttons = inner.querySelectorAll(".actions a.btn");
    expect(buttons.length).toBe(2);
    expect(buttons[0].className).toBe("btn btn--primary");
    expect(buttons[0].getAttribute("href")).toBe("/go/");
    expect(buttons[1].className).toBe("btn btn--ghost btn--lg");
  });

  test("supports compact layout and explicit alignment override", async () => {
    const doc = await getSite().getDoc("hero-compact/index.html");
    const header = doc.querySelector("header.hero");
    expect(header.classList.contains("hero--compact")).toBe(true);
    expect(header.classList.contains("hero--center")).toBe(true);
  });

  test("supports split layout with copy and media figure", async () => {
    const doc = await getSite().getDoc("hero-split/index.html");
    const header = doc.querySelector("header.hero.hero--split");
    expect(header).not.toBeNull();
    expect(header.querySelector(".hero__copy h1").textContent).toBe(
      "Split Hero",
    );
    expect(header.querySelectorAll(".hero__copy .actions a.btn")).toHaveLength(
      2,
    );
    const img = header.querySelector(".hero__media img");
    expect(img).not.toBeNull();
    expect(img.getAttribute("alt")).toBe("Festival crowd");
  });

  test("loads the leading split hero eagerly but defers the next background", async () => {
    const doc = await getSite().getDoc("hero-split/index.html");
    expect(doc.querySelector(".hero__media img").getAttribute("loading")).toBe(
      "eager",
    );
    expect(
      doc.querySelector(".image-background img").getAttribute("loading"),
    ).toBe("lazy");
  });

  test("hero buttons ignore page-level text/href/variant data", async () => {
    const doc = await getSite().getDoc("hero-leak/index.html");
    const buttons = doc.querySelectorAll("header.hero .actions a.btn");
    expect(buttons.length).toBe(2);
    expect(buttons[0].textContent).toBe("Primary Action");
    expect(buttons[0].getAttribute("href")).toBe("/go/");
    expect(buttons[0].className).toBe("btn btn--primary");
    expect(buttons[1].textContent).toBe("Ghost Action");
    expect(buttons[1].className).toBe("btn btn--ghost btn--lg");
  });
});

describe("image-background overlay", () => {
  test("only the first occurrence of a leading banner snippet loads eagerly", async () => {
    const doc = await getSite().getDoc("repeated-snippet/index.html");
    const banners = doc.querySelectorAll('img[alt="Banner"]');
    expect([...banners].map((img) => img.getAttribute("loading"))).toEqual([
      "eager",
      "lazy",
    ]);
  });

  test("footer media stays lazy even when it is the first image", async () => {
    const doc = await getSite().getDoc("hero/index.html");
    expect(doc.querySelector('img[alt="Footer"]').getAttribute("loading")).toBe(
      "lazy",
    );
  });

  test("renders markdown-only content in a .prose inside the figcaption", async () => {
    const doc = await getSite().getDoc("overlay-markdown/index.html");
    const prose = doc.querySelector(".image-background figcaption .prose");
    expect(prose).not.toBeNull();
    expect(prose.querySelector("h2").textContent).toBe("Overlay Heading");
  });

  test("renders prose content and buttons inside figcaption", async () => {
    const doc = await getSite().getDoc("overlay-buttons/index.html");
    const figcaption = doc.querySelector(".image-background figcaption");
    expect(childClasses(figcaption)).toEqual(["prose", "actions"]);
    expect(figcaption.querySelectorAll(".actions a.btn").length).toBe(2);
  });

  test("renders no figure when the block is media-only", async () => {
    const doc = await getSite().getDoc("overlay-media-only/index.html");
    const background = doc.querySelector(".image-background");
    expect(background).not.toBeNull();
    expect(background.querySelector("figure")).toBeNull();
  });
});
