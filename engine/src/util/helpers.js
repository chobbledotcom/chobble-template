import { statSync } from "node:fs";

/**
 * Return the cached value for `key`, creating and storing it when absent.
 * @template K, V
 * @param {Map<K, V>} map
 * @param {K} key
 * @param {() => V} create
 * @returns {V}
 */
export function getOrCreate(map, key, create) {
  const existing = map.get(key);
  if (existing !== undefined) return existing;
  const created = create();
  map.set(key, created);
  return created;
}

/** @param {(stats: import("node:fs").Stats) => boolean} check */
const statMatches = (check) => /** @param {string} filePath */ (filePath) => {
  const info = statSync(filePath, { throwIfNoEntry: false });
  return info ? check(info) : false;
};

/** @param {string} filePath */
export const isExistingDir = statMatches((stats) => stats.isDirectory());

/** @param {string} filePath */
export const isExistingFile = statMatches((stats) => stats.isFile());
