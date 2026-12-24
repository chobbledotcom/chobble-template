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
  /** @type {TemplatePage[]} */
  #items = [];
  /** @type {Map<string, TemplatePage[]>} */
  #byTag = new Map();
  /** @type {Set<string>} */
  #publishedUrls = new Set();

  /** @param {TemplatePage} page */
  add(page) {
    this.#items = [...this.#items, page];
    for (const name of getIncludedCollectionNames(page.data)) {
      const bucket = getOrCreate(this.#byTag, name, () => []);
      this.#byTag.set(name, [...bucket, page]);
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
    return this.#items.slice();
  }

  /** @param {string} tag */
  getFilteredByTag(tag) {
    // Callbacks may sort their result in place. Never expose the index.
    const items = tag ? this.#byTag.get(tag) : this.#items;
    return items ? items.toSorted(byDateAndPath) : [];
  }
}
