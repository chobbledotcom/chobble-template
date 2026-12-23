import { menuForLanguage } from "#utils/navigation-utils.js";

/** @typedef {import("#lib/types").EleventyCollectionItem & {data: {pageLanguage: {code: string}}}} NavigationPage */

/** @param {{ getAll(): NavigationPage[], hasPublishedUrl?: (url: string) => boolean }} collection */
export const navigationLinks = (collection) => {
  const pages = collection.getAll();
  const links = pages.flatMap(({ data, url: pageUrl }) => {
    if (!data.eleventyNavigation) return [];
    const key = data.eleventyNavigation.key || data.name;
    const {
      url = pageUrl,
      pinned = false,
      order = pinned ? 0 : Number.MAX_SAFE_INTEGER,
    } = data.eleventyNavigation;
    return [
      {
        key,
        title: data.eleventyNavigation.title || key,
        url,
        parent: data.eleventyNavigation.parent || "",
        order,
        pinned,
        thumbnail: data.thumbnail,
        language: data.pageLanguage.code,
      },
    ];
  });
  const languages = Map.groupBy(links, (link) => link.language);
  const hasSearch = collection.hasPublishedUrl?.("/search/");
  return {
    hasSearch: hasSearch ?? pages.some((page) => page.url === "/search/"),
    menus: Object.fromEntries(Array.from(languages, menuForLanguage)),
  };
};
