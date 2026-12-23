import { statSync } from "node:fs";

/**
 * @typedef {import("#image/image.js").default} ImageJob
 * @typedef {import("@11ty/eleventy-fetch").AssetCache} AssetCache
 */

const state = {
  /** @type {Map<string, ImageJob>} */
  jobs: new Map(),
  /** @type {Set<string | Buffer>} */
  inputs: new Set(),
  /** @type {Set<string | Buffer>} */
  checked: new Set(),
  /** @type {WeakSet<AssetCache>} */
  refreshedRemotes: new WeakSet(),
  /** @type {Set<AssetCache>} */
  fetchedThisBuild: new Set(),
  memoryHits: 0,
  diskHits: 0,
};

export const resetCaches = () => {
  state.jobs.clear();
  state.inputs.clear();
  state.checked.clear();
  for (const remote of state.fetchedThisBuild)
    state.refreshedRemotes.add(remote);
  state.fetchedThisBuild.clear();
  state.memoryHits = 0;
  state.diskHits = 0;
};

export const cacheCounts = () => ({
  total: state.inputs.size + state.memoryHits,
  cached: state.diskHits + state.memoryHits,
});

/** @param {string | Buffer} input */
export const recordInput = (input) => {
  state.inputs.add(input);
};

/** @param {AssetCache | undefined} assetCache */
export const canReuseRemoteOutputs = (assetCache) => {
  if (!assetCache) return true;
  if (
    assetCache.wasLastFetchCacheHit() ||
    state.refreshedRemotes.has(assetCache)
  ) {
    return true;
  }
  state.fetchedThisBuild.add(assetCache);
  return false;
};

/** @param {ImageJob} image */
export const cacheImage = (image) => {
  const key = image.getInMemoryCacheKey();
  const existing = state.jobs.get(key);
  if (existing) {
    state.memoryHits++;
    return existing;
  }
  state.jobs.set(key, image);
  return image;
};

// One lookup per output, one hit entry per input. A miss must not mask
// a file written later in the same build by another set of widths.
/**
 * @param {string} path
 * @param {string | Buffer} input
 */
export const cachedOutputSize = (path, input) => {
  const size = statSync(path, { throwIfNoEntry: false })?.size;
  state.inputs.add(input);
  if (!state.checked.has(input)) {
    state.checked.add(input);
    if (size !== undefined) state.diskHits++;
  }
  return size;
};
