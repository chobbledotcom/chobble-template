import { inspect } from "node:util";

/** @param {unknown} tags */
export function validPageTags(tags) {
  return !tags || typeof tags === "string" || Array.isArray(tags);
}

/** @param {unknown} tags @param {string} [file] */
function pageTags(tags, file) {
  if (!tags) return [];
  if (typeof tags === "string") return tags.split(",");
  if (Array.isArray(tags)) return tags;
  const source = file ? ` in template: ${file}` : "";
  throw new Error(
    `String or Array expected for \`tags\`${source}. Received: ${inspect(tags, { depth: null })}`,
  );
}

/** @param {unknown} tags @param {string} file */
export function normalizePageTags(tags, file) {
  return [...new Set(pageTags(tags, file).map(String))];
}

/** @param {Record<string, unknown>} data @param {string} file */
export function normalizeDataTags(data, file) {
  if ("tags" in data) data.tags = normalizePageTags(data.tags, file);
  return data;
}

/** @param {Set<string>} names @param {unknown} exclude */
function removeExcludedCollections(names, exclude) {
  if (typeof exclude === "string") names.delete(exclude);
  else if (Array.isArray(exclude)) {
    for (const name of exclude) names.delete(name);
  }
}

/** @param {Record<string, unknown>} data */
export function getIncludedCollectionNames(data) {
  if (data.eleventyExcludeFromCollections === true) return [];
  // Merging layout, directory and page data can repeat a tag. Index each
  // page just once, even if the author also supplied the implicit "all".
  const names = new Set(["all"]);
  for (const tag of pageTags(data.tags)) {
    const name = String(tag);
    if (name) names.add(name);
  }
  removeExcludedCollections(names, data.eleventyExcludeFromCollections);
  return names;
}
