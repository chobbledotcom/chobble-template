import { debuglog } from "node:util";
import PQueue from "p-queue";

import BuildLogger from "#image/build-logger.js";
import { cacheCounts, resetCaches } from "#image/caches.js";
import DirectoryManager from "#image/directory-manager.js";
import { getDefaults } from "#image/global-options.js";
import Image from "#image/image.js";

const debug = debuglog("chobble:image");

const buildLogger = new BuildLogger();
const directoryManager = new DirectoryManager();

/* Queue */
const processingQueue = new PQueue({
  concurrency: getDefaults().concurrency,
});
processingQueue.on("active", () => {
  debug(
    `Concurrency: ${processingQueue.concurrency}, Size: ${processingQueue.size}, Pending: ${processingQueue.pending}`,
  );
});

/**
 * @param {import("./types/index.d.ts").LoggerHost} eleventyConfig
 */
export function setupLogger(eleventyConfig) {
  const logger = eleventyConfig?.logger;
  if (typeof logger?.logWithOptions !== "function") {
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
  return Image.create(src, opts).queue(
    processingQueue,
    buildLogger,
    directoryManager,
  );
}

export { generateHTML } from "#image/generate-html.js";
