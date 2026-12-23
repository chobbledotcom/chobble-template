/**
 * Central registry for the site's standalone Eleventy filters.
 *
 * Every entry in FILTERS is registered under its key, so this file is the
 * single place to see which simple filters exist.
 *
 * A code-quality test asserts every registered filter is referenced by a
 * template, so an entry here must have a consumer under src/.
 */
import {
  generalGuides,
  guidesByCategory,
  guidesForProperty,
} from "#collections/guides.js";
import {
  splitBlocksForLayout,
  validatePageBodyContent,
} from "#eleventy/blocks.js";
import {
  breadcrumbsFilter,
  withSchemaBreadcrumbs,
  withSchemaLanguage,
} from "#eleventy/breadcrumbs.js";
import { getBySlug, getItemsByPath } from "#eleventy/collection-lookup.js";
import { fileInfo } from "#eleventy/file-info.js";
import { registerFilters } from "#eleventy/register.js";
import { getBodyClasses } from "#eleventy/style-bundle.js";
import { getIcon, renderIcon, socialIcon } from "#media/iconify.js";
import {
  getBlockContainerWidth,
  getBlockTemplate,
} from "#utils/block-schema.js";
import { canonicalUrl } from "#utils/canonical-url.js";
import { filterItems } from "#utils/collection-filter.js";
import { formatPrice } from "#utils/format-price.js";
import { sort } from "#utils/fp/array.js";
import { memoize, memoizeByRef } from "#utils/fp/memoize.js";
import { frozenObject } from "#utils/fp/object.js";
import { compareBy } from "#utils/fp/sorting.js";
import { datesFor, formatIso } from "#utils/git-dates.js";
import * as schema from "#utils/schema-json.js";
import { sortItems } from "#utils/sorting.js";
import {
  isBunnyVideo,
  isYouTubeId,
  videoEmbedUrl,
  videoThumbnail,
} from "#utils/video.js";

const BUILD_TIMESTAMP = Math.floor(Date.now() / 1000);

/**
 * Append a build-time cache-busting query string in production builds.
 * @param {string} url
 */
const cacheBust = (url) => {
  const isProduction = process.env.ELEVENTY_RUN_MODE === "build";
  return isProduction ? `${url}?cached=${BUILD_TIMESTAMP}` : url;
};

/**
 * Remove matches of a regex pattern from a string and trim the result.
 *
 * Used by the link-columns block so authors can strip repetitive text
 * (e.g. `"Service in "` from titles like "Service in Town A") without
 * editing the source item titles.
 *
 * @param {string} str - Source string.
 * @param {string | null | undefined} pattern - JavaScript regex source (global flag is applied).
 * @returns {string} String with all matches removed and whitespace trimmed.
 *   Returns the input unchanged if `pattern` is falsy.
 */
const removePattern = (str, pattern) => {
  if (!pattern) return str;
  return str.replace(new RegExp(pattern, "g"), "").trim();
};

/**
 * Split a string into ordered segments around `#hashtag` matches so a template
 * can wrap the tag segments in markup (e.g. a muted span) without any HTML
 * being constructed in JS.
 *
 * @param {string | null | undefined} str - Source string.
 * @returns {Array<{ text: string, isTag: boolean }>} Ordered segments. Tag
 *   segments include the leading `#`. Returns an empty array for non-string or
 *   empty input.
 */
const splitHashtags = (str) => {
  if (typeof str !== "string" || str === "") return [];
  // Capturing group keeps matches in the split output at odd indexes.
  return str
    .split(/(#\w+)/)
    .map((text, index) => ({ text, isTag: index % 2 === 1 }))
    .filter((segment) => segment.text !== "");
};

const byName = sort(compareBy((item) => item.data.name));

/**
 * Alphabetise a collection, drop the current page, and attach the separator
 * each entry needs in a prose list ("a, b and c").
 * @param {readonly { url: string, data: { name: string } }[] | null | undefined} collection
 * @param {string} currentUrl
 */
const prepareItemsTextList = (collection, currentUrl) => {
  if (!collection?.length) return [];
  const filtered = byName(collection.filter((item) => item.url !== currentUrl));
  /** @param {number} index */
  const separator = (index) => {
    if (index === filtered.length - 1) return "";
    if (index === filtered.length - 2) return " and ";
    return ", ";
  };
  return filtered.map((item, index) => ({
    url: item.url,
    name: item.data.name,
    separator: separator(index),
  }));
};

/**
 * @param {import("#lib/types/schema.d.ts").PageSchema} meta
 * @param {string[]} [tags]
 */
const schemaJson = (meta, tags = []) => {
  const graph = [
    schema.organizationNode(meta.organization),
    meta.breadcrumbs && schema.breadcrumbNode(meta.breadcrumbs),
    {
      "@type": "WebSite",
      "@id": `${meta.site.url}#website`,
      url: meta.site.url,
      name: meta.site.name,
      description: meta.site.description,
      inLanguage: meta.language,
    },
    meta.faq && schema.faqNode(meta.faq),
    schema.pageNode(meta, tags),
  ].filter(Boolean);
  // A literal closing tag ends the script element even inside a JSON string.
  return JSON.stringify({
    "@context": "https://schema.org",
    "@graph": graph,
  }).replaceAll("<", "\\u003c");
};

// Paginated URLs share a source. The collection is new on each rebuild,
// so a commit made while watching cannot leave a stale lastmod.
const datesByCollection = memoizeByRef(() => memoize(datesFor));

/** Filter name → implementation, registered verbatim by configureFilters. */
const FILTERS = frozenObject({
  blockContainerWidth: getBlockContainerWidth,
  blockTemplate: getBlockTemplate,
  breadcrumbsFilter,
  cacheBust,
  canonicalUrl,
  fileInfo,
  filterItems,
  formatPrice,
  generalGuides,
  getBodyClasses,
  getBySlug,
  getItemsByPath,
  /** @param {string} path @param {readonly unknown[]} [pages] */
  gitDates: (path, pages) =>
    pages ? datesByCollection(pages)(path) : datesFor(path),
  guidesByCategory,
  guidesForProperty,
  icon: getIcon,
  isBunnyVideo,
  isoDate: formatIso,
  isYouTubeId,
  /**
   * @template {{ data: { rating: number } }} T
   * @param {readonly T[]} reviews
   * @param {number | undefined} rating
   */
  minimumRating: (reviews, rating) =>
    reviews.filter(
      (review) => rating !== undefined && review.data.rating >= rating,
    ),
  prepareItemsTextList,
  removePattern,
  renderIcon,
  schemaJson,
  socialIcon,
  sortItems: sort(sortItems),
  splitBlocksForColumns: splitBlocksForLayout,
  splitHashtags,
  validatePageBodyContent,
  videoEmbedUrl,
  videoThumbnail,
  withSchemaBreadcrumbs,
  withSchemaLanguage,
});

export { FILTERS };

/** @param {import("#lib/types").UserConfig} eleventyConfig */
export const configureFilters = (eleventyConfig) =>
  registerFilters(eleventyConfig)(FILTERS);
