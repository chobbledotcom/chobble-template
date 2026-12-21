import { menuForLanguage } from "#utils/navigation-utils.js";

/** @typedef {import("#lib/types").EleventyCollectionItem & {data: {pageLanguage: {code: string}}}} NavigationPage */

/** @param {{ getAll(): NavigationPage[] }} collection */
const navigationLinks = (collection) => {
  const pages = collection.getAll();
  const links = pages.flatMap(({ data, url: pageUrl }) => {
    const nav = data.eleventyNavigation;
    if (!nav) return [];
    const key = nav.key || data.name;
    const {
      url = pageUrl,
      pinned = false,
      order = pinned ? 0 : Number.MAX_SAFE_INTEGER,
    } = nav;
    return [
      {
        key,
        title: nav.title || key,
        url,
        parent: nav.parent || "",
        order,
        pinned,
        thumbnail: data.thumbnail,
        language: data.pageLanguage.code,
      },
    ];
  });
  const languages = Map.groupBy(links, (link) => link.language);
  return {
    hasSearch: pages.some((page) => page.url === "/search/"),
    menus: Object.fromEntries(Array.from(languages, menuForLanguage)),
  };
};

/** @param {import("#lib/types").UserConfig} eleventyConfig */
export const configureNavigation = (eleventyConfig) =>
  eleventyConfig.addCollection("navigationLinks", navigationLinks);
