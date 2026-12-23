import { describe, expect, test } from "vitest";
import { configureListings } from "#collections/listings.js";
import { createMockEleventyConfig, item } from "#test/test-utils.js";

const { collections } = createMockEleventyConfig(configureListings);
const menus = (...pages) =>
  collections.navigationLinks({ getAll: () => pages }).menus;
const menuItemPage = (name, eleventyNavigation, code = "en") => ({
  ...item(name, { eleventyNavigation, pageLanguage: { code } }),
  url: `/${name.toLowerCase()}/`,
});
const menuTitles = (entries) => entries.map((entry) => entry.title);

describe("navigationLinks", () => {
  test("omits pages with no menu entry or an explicit opt-out", () => {
    const { en } = menus(
      menuItemPage("Include", { key: "Included" }),
      menuItemPage("Absent"),
      menuItemPage("Disabled", false),
    );
    expect(menuTitles(en)).toEqual(["Included"]);
  });

  test("pinned links lead; explicit orders precede unordered entries", () => {
    const { en } = menus(
      menuItemPage("Zebra", { key: "Z" }),
      menuItemPage("Late", { key: "Late", order: 2000 }),
      menuItemPage("First", { key: "First", order: 0 }),
      menuItemPage("Apple", { key: "A" }),
      menuItemPage("Featured", { key: "Featured", order: 4, pinned: true }),
    );
    expect(menuTitles(en)).toEqual(["Featured", "First", "Late", "A", "Z"]);
  });

  test("breaks equal orders by key or page name, not the display title", () => {
    const { en } = menus(
      menuItemPage("Zebra", { order: 1 }),
      menuItemPage("Apple", { order: 1 }),
      menuItemPage("Third", { key: "Banana", title: "Yellow", order: 1 }),
    );
    expect(menuTitles(en)).toEqual(["Apple", "Yellow", "Zebra"]);
  });

  test("nests only under a matching parent in the same language", () => {
    const { en, de } = menus(
      menuItemPage("Advice", { key: "Advice", parent: "Help" }),
      menuItemPage("Support", { key: "Help" }),
      menuItemPage("Hilfe", { key: "Help", title: "Hilfe" }, "de"),
      menuItemPage("Kontakt", { key: "Kontakt", parent: "Help" }, "de"),
      menuItemPage("Other", { key: "Other", parent: "Advice" }, "de"),
    );
    expect(menuTitles(en)).toEqual(["Help"]);
    expect(menuTitles(en[0].children)).toEqual(["Advice"]);
    expect(menuTitles(de)).toEqual(["Hilfe"]);
    expect(menuTitles(de[0].children)).toEqual(["Kontakt"]);
  });

  test("identifies the page when neither a key nor a name is available", () => {
    expect(() => menus({ ...menuItemPage("", {}), url: "/empty/" })).toThrow(
      "Missing navigation key or page name for /empty/",
    );
  });

  test("reports ambiguous parent keys with their language", () => {
    expect(() =>
      menus(
        menuItemPage("One", { key: "Help" }),
        menuItemPage("Two", { key: "Help" }),
      ),
    ).toThrow('Duplicate navigation key "Help" in language "en"');
  });

  test("detects published search pages even when excluded from collections", () => {
    expect(
      collections.navigationLinks({
        getAll: () => [menuItemPage("Home", { key: "Home" })],
        hasPublishedUrl: (url) => url === "/search/",
      }).hasSearch,
    ).toBe(true);
    expect(
      collections.navigationLinks({
        getAll: () => [menuItemPage("Home", { key: "Home" })],
        hasPublishedUrl: () => false,
      }).hasSearch,
    ).toBe(false);
  });
});
