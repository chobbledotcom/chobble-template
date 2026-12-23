import { describe, expect, test } from "vitest";
import { useSharedSite } from "#test/test-site-factory.js";

const menuPage = (slug, key, options = {}, extra = {}) => ({
  path: `pages/${slug}.md`,
  frontmatter: {
    name: key,
    eleventyNavigation: { key, ...options },
    ...extra,
  },
});

const thumbnail = "src/images/placeholders/blue.svg";
const getSite = useSharedSite({
  config: {
    nav_thumbnails: true,
    placeholder_images: false,
    navigation_content_anchor: true,
  },
  files: [
    menuPage("products", "Products", {}, { thumbnail }),
    menuPage("tools", "Tools", { parent: "Products", order: 2 }, { thumbnail }),
    menuPage("parts", "Parts", { parent: "Products", order: 1 }),
    menuPage("spares", "Spares", { parent: "Parts" }),
    menuPage("section", "Section", {}, { permalink: false, layout: false }),
    menuPage("shop", "Shop", {
      title: "Shop <online>",
      url: "https://shop.test/?a=1&b=2",
    }),
  ],
});

const menu = async () =>
  (await getSite().getDoc("tools/index.html")).querySelector(".site-menu");

describe("rendered site menu", () => {
  test("marks the anchored page and its section, but not siblings", async () => {
    const links = (await menu()).querySelectorAll("a.active");
    expect(
      [...links].map((link) => [
        link.getAttribute("href"),
        link.getAttribute("aria-current"),
      ]),
    ).toEqual([
      ["/products/#content", "true"],
      ["/tools/#content", "page"],
    ]);
  });

  test("keeps ordered siblings and deeper submenus under their parents", async () => {
    const children = (await menu()).querySelector(
      'a[href="/products/#content"] + ul',
    );
    expect(
      [...children.querySelectorAll(":scope > li > a")].map((a) =>
        a.textContent.trim(),
      ),
    ).toEqual(["Parts", "Tools"]);
    expect(children.querySelector("li > ul a").getAttribute("href")).toBe(
      "/spares/#content",
    );
  });

  test("shows thumbnails only beside nested entries", async () => {
    const nav = await menu();
    expect(nav.querySelector('a[href="/products/#content"] img')).toBeNull();
    expect(nav.querySelector('a[href="/tools/#content"] img')).not.toBeNull();
  });

  test("preserves an external target and displays the label as text", async () => {
    const link = (await menu()).querySelector('a[href^="https://shop.test/"]');
    expect(link.getAttribute("href")).toBe("https://shop.test/?a=1&b=2");
    expect(link.textContent.trim()).toBe("Shop <online>");
  });

  test("leaves a section without a destination unlinked", async () => {
    const section = (await menu()).querySelector("a:not([href])");
    expect(section.textContent.trim()).toBe("Section");
  });

  test("omits the search form when there is no search page", async () => {
    expect((await menu()).querySelector(".search-box")).toBeNull();
  });
});
