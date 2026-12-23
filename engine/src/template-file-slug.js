import { posix as path } from "node:path";
import { stripDotSlash } from "#engine/util/path-normalizer.js";

// Also the lookup order for shorthand layouts.
export const TEMPLATE_EXTENSIONS = Object.freeze(["html", "liquid", "md"]);
/** @param {string} file */
export const isTemplate = (file) =>
  TEMPLATE_EXTENSIONS.includes(path.extname(file).slice(1).toLowerCase());

// An explicit false, null or empty string suppresses both the wrapper and
// its data. Only front matter hasn't already passed through mergeData.
/** @param {Record<string, unknown>} frontMatter @param {Record<string, unknown>} local @param {Record<string, unknown>} global */
export function layoutKey(frontMatter, local, global) {
  if (Object.hasOwn(frontMatter, "override:layout"))
    return frontMatter["override:layout"];
  if (Object.hasOwn(frontMatter, "layout")) return frontMatter.layout;
  return Object.hasOwn(local, "layout") ? local.layout : global.layout;
}

/** @param {string} path @param {(file: string) => boolean} exists */
export function findLayout(path, exists) {
  if (isTemplate(path) && exists(path)) return path;
  for (const extension of TEMPLATE_EXTENSIONS) {
    const file = `${path}.${extension}`;
    if (exists(file)) return file;
  }
}

/**
 * Walk a layout chain from child to parent, stopping when `readEntry` returns
 * undefined or a cycle is detected.
 * @template T
 * @param {unknown} startKey
 * @param {(key: string) => { id: string, nextKey: unknown, value: T } | undefined} readEntry
 * @param {(entry: { id: string, nextKey: unknown, value: T }, startKey: string) => void} [onCycle]
 * @param {Set<string>} [seen]
 * @param {string} [origin]
 * @returns {T[]}
 */
export function walkLayoutChain(
  startKey,
  readEntry,
  onCycle,
  seen = new Set(),
  origin = typeof startKey === "string" ? startKey : "",
) {
  if (typeof startKey !== "string" || !startKey) return [];
  const entry = readEntry(startKey);
  if (!entry) return [];
  if (seen.has(entry.id)) {
    onCycle?.(entry, origin);
    return [];
  }
  seen.add(entry.id);
  return [
    entry.value,
    ...walkLayoutChain(entry.nextKey, readEntry, onCycle, seen, origin),
  ];
}

/** @param {string} slug */
const stripDate = (slug) => slug.replace(/^.*?\d{4}-\d{2}-\d{2}-/, "");

/** @param {string} inputPath @param {string} input */
export function templateFileInfo(inputPath, input) {
  const relative = inputPath.startsWith(input)
    ? inputPath.slice(input.length)
    : stripDotSlash(inputPath);
  const { dir, name } = path.parse(relative);
  const slug = stripDate(name);
  // Index pages inherit the directory slug, but retain /index in the stem.
  return {
    dir,
    name,
    fileSlug: slug === "index" ? stripDate(path.basename(dir)) : slug,
    filePathStem: `/${path.join(dir, slug)}`,
  };
}
