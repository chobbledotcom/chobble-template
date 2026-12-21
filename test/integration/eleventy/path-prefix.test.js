import { describe, expect, test } from "vitest";
import { useSharedSite } from "#test/test-site-factory.js";

const PATH_PREFIX = "/project/";
const SITE_URL = "https://deployment.test/project";

const getSite = useSharedSite({
  env: { PATH_PREFIX, SITE_URL },
  images: ["party.jpg"],
  processImages: true,
  files: [
    {
      path: "pages/about.md",
      frontmatter: {
        name: "About",
        permalink: "/about/",
        redirect_from: ["/old-about/", "/more-about"],
        image: "party.jpg",
        blocks: [
          {
            type: "markdown",
            content:
              "# About\n\n![People celebrating](/images/party.jpg)\n\n[Home](/)",
          },
        ],
      },
      content: "",
    },
    {
      path: "pages/search.md",
      frontmatter: {
        name: "Search",
        permalink: "/search/",
        blocks: [{ type: "include", file: "search-results.html" }],
      },
      content: "",
    },
    {
      path: "news/2024-01-01-update.md",
      frontmatter: {
        name: "Project update",
        blocks: [
          {
            type: "markdown",
            content:
              "[Details](../details/?view=full#top) and [CDN](//cdn.test/a).",
          },
        ],
      },
      content: "",
    },
  ],
});

describe("project-site path prefix", () => {
  test("prefixes final HTML links and assets", async () => {
    const doc = await getSite().getDoc("about/index.html");
    expect(
      doc.querySelector('link[rel="stylesheet"]').getAttribute("href"),
    ).toMatch(/^\/project\/css\/design-system-bundle\.css\?cached=/);
    expect(doc.querySelector('a[href="/project/"]')).not.toBeNull();
    expect(
      doc.querySelector("script[data-path-prefix]").dataset.pathPrefix,
    ).toBe(PATH_PREFIX);
  });

  test("processes Markdown images before prefixing generated URLs", async () => {
    const doc = await getSite().getDoc("about/index.html");
    const picture = doc.querySelector(".image-wrapper picture");
    expect(picture).not.toBeNull();
    expect(picture.querySelector("img").getAttribute("src")).toMatch(
      /^\/project\/img\//,
    );
    for (const source of picture.querySelectorAll("source")) {
      expect(source.getAttribute("srcset")).toContain("/project/img/");
    }
  });

  test("keeps self-hosted font URLs under the project path", () => {
    const css = getSite().getOutput("css/design-system-bundle.css");
    const fontUrls = [
      ...css.matchAll(/url\(["']?([^"')]+\/fonts\/[^"')]+)/g),
    ].map(([, url]) => url);
    expect(fontUrls.length).toBeGreaterThan(0);
    for (const fontUrl of fontUrls) {
      const resolved = new URL(
        fontUrl,
        `${SITE_URL}/css/design-system-bundle.css`,
      );
      expect(resolved.pathname).toMatch(/^\/project\/assets\/fonts\//);
    }
  });

  test("prefixes feed assets while retaining absolute feed URLs", () => {
    const feed = getSite().getOutput("feed.xml");
    expect(feed).toContain(
      `<?xml-stylesheet href="${PATH_PREFIX}assets/pretty-atom-feed.xsl"`,
    );
    expect(feed).toContain(`<link href="${SITE_URL}/feed.xml" rel="self"`);
    expect(feed).toContain(`${SITE_URL}/news/update/`);
  });

  test("resolves feed links against the post without prefixing other hosts", () => {
    const feed = getSite().getOutput("feed.xml");
    expect(feed).toContain(`href="${SITE_URL}/news/details/?view=full#top"`);
    expect(feed).toContain('href="https://cdn.test/a"');
  });

  test("uses the latest post date in UTC for the feed and its entry", () => {
    const feed = getSite().getOutput("feed.xml");
    expect(feed.match(/<updated>[^<]+<\/updated>/g)).toEqual([
      "<updated>2024-01-01T00:00:00Z</updated>",
      "<updated>2024-01-01T00:00:00Z</updated>",
    ]);
  });

  test("uses the deployment path in canonical and structured metadata", async () => {
    const html = getSite().getOutput("about/index.html");
    expect(html).toContain(`content="${SITE_URL}/about/"`);
    expect(html).toContain(`${SITE_URL}/images/party.jpg`);
    const doc = await getSite().getDoc("about/index.html");
    const script = doc.querySelector('script[type="application/ld+json"]');
    expect(JSON.parse(script.textContent)["@graph"]).toContainEqual(
      expect.objectContaining({ "@type": "WebSite", url: SITE_URL }),
    );
    expect(html).not.toContain("chobble-template.example.com");
  });

  test.each([
    "old-about",
    "more-about",
  ])("prefixes every redirect target from %s exactly once", async (from) => {
    const html = getSite().getOutput(`${from}/index.html`);
    const doc = await getSite().getDoc(`${from}/index.html`);
    expect(
      doc.querySelector('link[rel="canonical"]').getAttribute("href"),
    ).toBe(`${SITE_URL}/about/`);
    expect(html).toContain(`location = "${PATH_PREFIX}about/"`);
    expect(html).toContain(`url=${PATH_PREFIX}about/`);
    expect(html).toContain(`href="${PATH_PREFIX}about/"`);
    expect(html).not.toContain("/project/project/");
  });
});
