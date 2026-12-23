import { ROOT_DIR } from "#lib/paths.js";
import { buildDocsReferences } from "#utils/docs-references.js";
import { groupByWithCache } from "#utils/fp/memoize.js";
import { normaliseSlug } from "#utils/slug-utils.js";

/** @typedef {{data: {"guide-category"?: string, property?: string}}} Guide */

const indexByGuideCategory = groupByWithCache(
  /** @param {Guide} guide */
  (guide) => {
    const category = guide.data["guide-category"];
    return category ? [normaliseSlug(category)] : [];
  },
);

/**
 * @template {Guide} T
 * @param {readonly T[]} guidePages
 * @param {string} categorySlug
 * @returns {T[]}
 */
const guidesByCategory = (guidePages, categorySlug) =>
  indexByGuideCategory(guidePages)[categorySlug] ?? [];

/**
 * Guide categories or pages with no property of their own, i.e. the ones that
 * belong in a site-wide guide listing rather than a single property's guide.
 *
 * @template {Guide} T
 * @param {readonly T[]} guides
 * @returns {T[]}
 */
const generalGuides = (guides) =>
  guides.filter((guide) => !guide.data.property);

/**
 * Guide categories or pages to show within one property's guide: the ones
 * tagged with that property, plus the general ones that apply everywhere.
 * With no property slug (a category that isn't tied to a property) only the
 * general ones are left.
 *
 * @template {Guide} T
 * @param {readonly T[]} guides
 * @param {string | undefined | null} propertySlug
 * @returns {T[]}
 */
const guidesForProperty = (guides, propertySlug) => {
  if (!propertySlug) return generalGuides(guides);
  const slug = normaliseSlug(propertySlug);
  return guides.filter((guide) => {
    const { property } = guide.data;
    return !property || normaliseSlug(property) === slug;
  });
};

/** @param {import("#lib/types").UserConfig} config */
export const configureGuides = (config) => {
  // Shared templates still need empty collections when a fork drops the guides.
  for (const tag of ["guide-pages", "guide-categories"]) {
    config.addCollection(tag, (api) => api.getFilteredByTag(tag));
  }
  config.addCollection(
    "docsReferences",
    buildDocsReferences.bind(null, ROOT_DIR),
  );
};

export { generalGuides, guidesByCategory, guidesForProperty };
