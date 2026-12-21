import { statSync } from "node:fs";

const jobs = new Map();
const inputs = new Set();
let memoryHits = 0;
let diskHits = 0;

export const resetCaches = () => {
  jobs.clear();
  inputs.clear();
  memoryHits = diskHits = 0;
};

export const cacheCounts = () => ({
  total: inputs.size + memoryHits,
  cached: diskHits + memoryHits,
});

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

// One lookup per output, one log entry per input. A miss must not mask
// a file written later in the same build by another set of widths.
export const cachedOutputSize = (path, input) => {
  const size = statSync(path, { throwIfNoEntry: false })?.size;
  if (!inputs.has(input)) {
    inputs.add(input);
    if (size !== undefined) diskHits++;
  }
  return size;
};
