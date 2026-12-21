import { orderThenString } from "#utils/fp/sorting.js";

/** @typedef {import("#lib/types/navigation.d.ts").NavigationEntry} NavigationEntry */
/** @typedef {import("#lib/types/navigation.d.ts").NavigationLink} NavigationLink */

/** @type {(a: NavigationLink, b: NavigationLink) => number} */
const byOrder = orderThenString(
  (link) => link.order,
  (link) => link.key,
);

// Adapted from @11ty/eleventy-navigation 1.0.5 (MIT, LICENSE).
/**
 * Index siblings once per language. A section with no menu entry in this
 * language stays hidden, along with its descendants.
 * @param {[string, NavigationLink[]]} group
 * @returns {[string, NavigationEntry[] | undefined]}
 */
export const menuForLanguage = ([language, links]) => {
  for (const [key, matches] of Map.groupBy(links, (link) => link.key)) {
    if (!key) {
      throw new Error(
        `Missing navigation key or page name for ${matches[0].url}`,
      );
    }
    if (matches.length > 1) {
      throw new Error(
        `Duplicate navigation key "${key}" in language "${language}"`,
      );
    }
  }
  const ordered = links.toSorted(
    (a, b) => Number(b.pinned) - Number(a.pinned) || byOrder(a, b),
  );
  const siblings = Map.groupBy(ordered, (link) => link.parent);
  /** @param {string} parent @returns {NavigationEntry[] | undefined} */
  const children = (parent) =>
    siblings.get(parent)?.map(({ key, title, url, thumbnail }) => ({
      key,
      title,
      url,
      thumbnail,
      children: children(key),
    }));
  return [language, children("")];
};

/**
 * @param {*} data - Page data containing eleventyNavigation and config
 * @param {import("#lib/types").EleventyNav | false} [nav] - The eleventyNavigation object, false to suppress, or undefined if not set
 * @returns {import("#lib/types").EleventyNav | false | undefined} The navigation object, potentially with url added
 */
export const withNavigationAnchor = (data, nav) => {
  const suffix = data.config?.internal_link_suffix;
  const skipAnchor = !nav || !suffix || nav.url || data.page.url === false;
  if (skipAnchor) return nav;

  return {
    ...nav,
    url: `${data.page.url}${suffix}`,
  };
};

/**
 * Builds eleventyNavigation, respecting existing nav config if present.
 * If data.eleventyNavigation exists, uses it (with anchor). Otherwise calls buildNav.
 * @param {*} data - Page data
 * @param {(data: *) => import("#lib/types").EleventyNav | false | undefined} buildNav - Function that takes data and returns navigation config
 * @returns {import("#lib/types").EleventyNav | false | undefined} The navigation object
 */
export const buildNavigation = (data, buildNav) => {
  if (data.eleventyNavigation) {
    return withNavigationAnchor(data, data.eleventyNavigation);
  }
  return buildNav(data);
};
