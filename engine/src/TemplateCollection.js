import { getIncludedCollectionNames } from "./Data/CollectionNames.js";

function byDateAndPath(a, b) {
  const date = a.date.getTime() - b.date.getTime();
  if (date !== 0 || a.inputPath === b.inputPath) return date;
  return a.inputPath < b.inputPath ? -1 : 1;
}

export default class TemplateCollection {
  #items = [];
  #byTag = new Map();
  #publishedUrls = new Set();

  add(page) {
    this.#items.push(page);
    for (const name of getIncludedCollectionNames(page.data)) {
      if (!this.#byTag.has(name)) this.#byTag.set(name, []);
      this.#byTag.get(name).push(page);
    }
  }

  addPublished(page) {
    if (page.outputPath !== false && typeof page.url === "string") {
      this.#publishedUrls.add(page.url);
    }
  }

  hasPublishedUrl(url) {
    return this.#publishedUrls.has(url);
  }

  getAll() {
    return this.#items.slice();
  }

  getFilteredByTag(tag) {
    // Callbacks may sort their result in place. Never expose the index.
    const items = tag ? this.#byTag.get(tag) : this.#items;
    return items ? items.toSorted(byDateAndPath) : [];
  }
}
