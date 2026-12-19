import { describe, expect, test, vi } from "vitest";
import ComputedData from "#engine/Data/ComputedData.js";
import { ErrorHandler } from "#engine/Errors/ErrorHandler.js";
import TemplatePermalink from "#engine/TemplatePermalink.js";
import { useSharedSite } from "#test/test-site-factory.js";

describe("template syntax", () => {
  const getSite = useSharedSite({
    files: [
      {
        path: "example.md",
        frontmatter: {
          layout: false,
          name: "Example",
          snippet: "**{{ name }}**",
        },
        content: '# {{ name }}\n\n{{ snippet | renderContent: "md" }}',
      },
    ],
  });

  test("evaluates Liquid before rendering a Markdown file", async () => {
    const doc = await getSite().getDoc("example/index.html");
    expect(doc.querySelector("h1").textContent).toBe("Example");
  });

  test("leaves Liquid literal in explicitly rendered Markdown", async () => {
    const doc = await getSite().getDoc("example/index.html");
    expect(doc.querySelector("strong").textContent).toBe("{{ name }}");
  });
});

// Adapted from Eleventy's ComputedDataTest and TemplatePermalinkTest (engine/LICENSE).
describe("Chobble engine", () => {
  test("resolves async computed fields declared after their consumers", async () => {
    const computed = new ComputedData();
    computed.add("heading", async (data) => `Welcome to ${data.title}`);
    computed.add("title", async (data) => data.name.toUpperCase());
    const page = { name: "Berlin" };
    await computed.setupData(page);
    expect(page.heading).toBe("Welcome to BERLIN");
  });

  test.each([
    [".", "index", undefined, "/", "index.html"],
    ["guide/", "guide", undefined, "/guide/", "guide/index.html"],
    ["news", "index", "2", "/news/2/", "news/2/index.html"],
  ])("publishes %s/%s at its clean URL", (dir, name, part, url, file) => {
    const route = TemplatePermalink.generate(dir, name, part);
    expect(route.toHref()).toBe(url);
    expect(route.toOutputPath()).toBe(file);
  });

  test("watch errors report the page and the underlying validation failure", () => {
    const handler = new ErrorHandler();
    const message = vi.fn();
    handler.logger = { message };
    const cause = new Error("Unknown block: carousel");
    handler.error(new Error("Rendering pages/home.md", { cause }), "Build");
    expect(message.mock.calls[0][0]).toMatch(
      /pages\/home\.md[\s\S]*Unknown block: carousel/,
    );
  });

  test("collection-only items have neither a URL nor an output file", () => {
    const route = new TemplatePermalink(false);
    expect(route.toHref()).toBe(false);
    expect(route.toOutputPath()).toBe(false);
  });
});
