import { debuglog } from "node:util";
import PQueue from "p-queue";

import BuildLogger from "./src/build-logger.js";
import Image from "./src/image.js";
import DirectoryManager from "./src/directory-manager.js";
import { getDefaults } from "./src/global-options.js";
import { cacheCounts, resetCaches } from "./src/caches.js";

const debug = debuglog("chobble:image");

let buildLogger = new BuildLogger();
let directoryManager = new DirectoryManager();

/* Queue */
let processingQueue = new PQueue({
  concurrency: getDefaults().concurrency
});
processingQueue.on("active", () => {
  debug( `Concurrency: ${processingQueue.concurrency}, Size: ${processingQueue.size}, Pending: ${processingQueue.pending}` );
});

/**
 * @param {import("./types/index.d.ts").LoggerHost} eleventyConfig
 */
export function setupLogger(eleventyConfig) {
  const logger = eleventyConfig?.logger;
  if(typeof logger?.logWithOptions !== "function") {
    return;
  }

  buildLogger.setupOnce(eleventyConfig, resetCaches, () => {
    const { total, cached } = cacheCounts();
    if (!total) return;
    const suffix = cached ? ` (${cached} cached)` : "";
    logger.logWithOptions({
      message: `${total} ${total === 1 ? "image" : "images"} optimized${suffix}`,
      prefix: Image.LOG_PREFIX,
      color: "green",
    });
  });
}

/**
 * @param {string | Buffer} src
 * @param {import("./types/index.d.ts").ImageOptions} [opts]
 */
export default function queueImage(src, opts = {}) {
  return Image.create(src, opts).queue(processingQueue, buildLogger, directoryManager);
}

export { generateHTML } from "./src/generate-html.js";
