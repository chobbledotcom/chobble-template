import { statSync } from "node:fs";

const jobs = new Map();
const inputs = new Set();
const checked = new Set();
const refreshedRemotes = new WeakSet();
const fetchedThisBuild = new Set();
let memoryHits = 0;
let diskHits = 0;

export const resetCaches = () => {
  jobs.clear();
  inputs.clear();
  checked.clear();
  for (const remote of fetchedThisBuild) refreshedRemotes.add(remote);
  fetchedThisBuild.clear();
  memoryHits = diskHits = 0;
};

export const cacheCounts = () => ({
  total: inputs.size + memoryHits,
  cached: diskHits + memoryHits,
});

export const recordInput = (input) => {
  inputs.add(input);
};

export const canReuseRemoteOutputs = (assetCache) => {
  if (!assetCache) return true;
  if (assetCache.wasLastFetchCacheHit() || refreshedRemotes.has(assetCache)) {
    return true;
  }
  fetchedThisBuild.add(assetCache);
  return false;
};

export const cacheImage = (image) => {
  const key = image.getInMemoryCacheKey();
  const existing = jobs.get(key);
  if (existing) {
    memoryHits++;
    return existing;
  }
  jobs.set(key, image);
  return image;
};

// One lookup per output, one hit entry per input. A miss must not mask
// a file written later in the same build by another set of widths.
export const cachedOutputSize = (path, input) => {
  const size = statSync(path, { throwIfNoEntry: false })?.size;
  inputs.add(input);
  if (!checked.has(input)) {
    checked.add(input);
    if (size !== undefined) diskHits++;
  }
  return size;
};
