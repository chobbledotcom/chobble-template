import path from "node:path";
import { addLeadingDotSlash, isRemoteUrl } from "#image/util.js";

export default class BuildLogger {
  /** @type {import("../types/index.d.ts").LoggerHost | undefined} */
  #eleventyConfig;

  constructor() {
    this.hasAssigned = false;
  }

  /**
   * @param {import("../types/index.d.ts").LoggerHost} eleventyConfig
   * @param {() => void} beforeCallback
   * @param {() => void} afterCallback
   */
  setupOnce(eleventyConfig, beforeCallback, afterCallback) {
    if (this.hasAssigned) {
      return;
    }

    this.hasAssigned = true;
    this.#eleventyConfig = eleventyConfig;

    eleventyConfig.on("eleventy.before", beforeCallback);
    eleventyConfig.on("eleventy.after", afterCallback);

    eleventyConfig.on("eleventy.reset", () => {
      this.hasAssigned = false;
      this.#eleventyConfig = undefined;
      beforeCallback();
    });
  }

  /** @param {string | Buffer} imageSource */
  getFriendlyImageSource(imageSource) {
    if (Buffer.isBuffer(imageSource)) {
      return "<Buffer>";
    }

    if (isRemoteUrl(imageSource)) {
      return imageSource;
    }
    if (path.isAbsolute(imageSource)) {
      // convert back to relative url
      return addLeadingDotSlash(path.relative(path.resolve("."), imageSource));
    }

    return addLeadingDotSlash(imageSource);
  }

  /** @param {string} message */
  log(message) {
    if (typeof this.#eleventyConfig?.logger?.logWithOptions !== "function") {
      return;
    }

    this.#eleventyConfig.logger.logWithOptions({
      message,
      type: "log",
      prefix: "[chobble/image]",
    });
  }
}
