import PQueue from "p-queue";
import { createDebug } from "obug";

import BuildLogger from "./src/build-logger.js";
import Image from "./src/image.js";
import DirectoryManager from "./src/directory-manager.js";
import { getDefaults } from "./src/global-options.js";
import { cacheCounts, resetCaches } from "./src/caches.js";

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

  buildLogger.setupOnce(eleventyConfig, resetCaches, () => {
    const { total, cached } = cacheCounts();
    if (!total) return;
    const suffix = cached ? ` (${cached} cached)` : "";
    eleventyConfig.logger.logWithOptions({
      message: `${total} ${total === 1 ? "image" : "images"} optimized${suffix}`,
      prefix: Image.LOG_PREFIX,
      color: "green",
    });
  });
}

export default function queueImage(src, opts = {}) {
  return Image.create(src, opts).queue(processingQueue, buildLogger, directoryManager);
}

export { generateHTML } from "./src/generate-html.js";
