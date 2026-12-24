import { getIncludedCollectionNames } from "#engine/data/collection-names.js";
import { getOrCreate } from "#engine/util/helpers.js";

/**
 * @typedef {import("#engine/template.js").TemplatePage} TemplatePage
 */

/**
 * @param {TemplatePage} a
 * @param {TemplatePage} b
 */
function byDateAndPath(a, b) {
  const date = a.date.getTime() - b.date.getTime();
  if (date !== 0 || a.inputPath === b.inputPath) return date;
  return a.inputPath < b.inputPath ? -1 : 1;
}

export default class TemplateCollection {
  /** @type {Set<TemplatePage>} */
  #items = new Set();
  /** @type {Map<string, Set<TemplatePage>>} */
  #byTag = new Map();
  /** @type {Set<string>} */
  #publishedUrls = new Set();

  /** @param {TemplatePage} page */
  add(page) {
    this.#items.add(page);
    for (const name of getIncludedCollectionNames(page.data)) {
      getOrCreate(this.#byTag, name, () => new Set()).add(page);
    }
  }

  /** @param {TemplatePage} page */
  addPublished(page) {
    if (page.outputPath !== false && typeof page.url === "string") {
      this.#publishedUrls.add(page.url);
    }
  }

  /** @param {string} url */
  hasPublishedUrl(url) {
    return this.#publishedUrls.has(url);
  }

  getAll() {
    return Array.from(this.#items);
  }

  /** @param {string} tag */
  getFilteredByTag(tag) {
    // Callbacks may sort their result in place. Never expose the index.
    const items = tag ? this.#byTag.get(tag) : this.#items;
    return items ? Array.from(items).toSorted(byDateAndPath) : [];
  }
}
