import PQueue from "p-queue";
import { createDebug } from "obug";

import BuildLogger from "./src/build-logger.js";
import Image from "./src/image.js";
import DirectoryManager from "./src/directory-manager.js";
import { getDefaults } from "./src/global-options.js";
import { memCache, diskCache } from "./src/caches.js";

const debug = createDebug("Eleventy:Image");

let buildLogger = new BuildLogger();
let directoryManager = new DirectoryManager();

/* Queue */
let processingQueue = new PQueue({
  concurrency: getDefaults().concurrency
});
processingQueue.on("active", () => {
  debug( `Concurrency: ${processingQueue.concurrency}, Size: ${processingQueue.size}, Pending: ${processingQueue.pending}` );
});

export function setupLogger(eleventyConfig) {
  if(typeof eleventyConfig?.logger?.logWithOptions !== "function") {
    return;
  }

  buildLogger.setupOnce(eleventyConfig, () => {
    // before build
    memCache.resetCount();
    diskCache.resetCount();
  }, () => {
    // after build
    let [memoryCacheHit] = memCache.getCount();
    let [diskCacheHit, diskCacheMiss] = diskCache.getCount();
    // these are unique images, multiple requests to optimize the same image are de-duplicated

    let cachedCount = memoryCacheHit + diskCacheHit;
    let optimizedCount = diskCacheMiss + diskCacheHit + memoryCacheHit;

    let msg = [];
    msg.push(`${optimizedCount} ${optimizedCount !== 1 ? "images" : "image"} optimized`);

    if(cachedCount > 0) {
      msg.push(` (${cachedCount} cached)`);
    }

    if(optimizedCount > 0) {
      eleventyConfig?.logger?.logWithOptions({
        message: msg.join(""),
        prefix: "[chobble/image]",
        color: "green",
      });
    }
  });
}

export default function queueImage(src, opts = {}) {
  let img = Image.create(src, opts);

  img.setQueue(processingQueue);
  img.setBuildLogger(buildLogger);
  img.setDirectoryManager(directoryManager);

  return img.queue();
}

export { generateHTML } from "./src/generate-html.js";
