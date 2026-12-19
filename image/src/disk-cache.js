export default class DiskCache {
  #existsCache;

  constructor(existsCache) {
    this.#existsCache = existsCache;
    this.hitCounter = 0;
    this.missCounter = 0;
    this.inputs = new Map();
  }

  resetCount() {
    this.hitCounter = 0;
    this.missCounter = 0;
  }

  getCount() {
    return [this.hitCounter, this.missCounter];
  }

  isCached(targetFile, sourceInput, incrementCounts = true) {
    // Disk cache runs once per output file, so we only increment counts once per input
    if(this.inputs.has(sourceInput)) {
      incrementCounts = false;
    }

    this.inputs.set(sourceInput, true);

    if(this.#existsCache.exists(targetFile)) {
      if(incrementCounts) {
        this.hitCounter++;
      }

      return true;
    }

    if(incrementCounts) {
      this.missCounter++;
    }

    return false;
  }
}
