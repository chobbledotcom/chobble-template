import { navigationLinks } from "#collections/navigation.js";
import { sortByDateDescending, sortItems } from "#utils/sorting.js";

/** @typedef {import("#lib/types").EleventyCollectionItem} Item */

/** @param {import("#lib/types").UserConfig} config */
export const configureListings = (config) => {
  // Hiding an item from its listing does not unpublish its own page.
  /**
   * @param {string} tag
   * @param {"hidden" | "no_index"} hideField
   * @param {(a: Item, b: Item) => number} compare
   */
  const addListing = (tag, hideField, compare) => {
    /** @param {import("#lib/types").EleventyCollectionApi} api */
    const listedItems = (api) =>
      api
        .getFilteredByTag(tag)
        .filter((item) => item.data[hideField] !== true)
        .sort(compare);
    config.addCollection(tag, listedItems);
  };

  config.addCollection("navigationLinks", navigationLinks);
  addListing("news", "no_index", sortByDateDescending);
  addListing("products", "hidden", sortItems);
  addListing("reviews", "hidden", sortByDateDescending);
};
