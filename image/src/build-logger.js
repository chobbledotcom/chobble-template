import path from "node:path";
import { TemplatePath } from "@11ty/eleventy-utils";

import Util from "./util.js";

export default class BuildLogger {
  #eleventyConfig;

  constructor() {
    this.hasAssigned = false;
  }

  setupOnce(eleventyConfig, beforeCallback, afterCallback) {
    if(this.hasAssigned) {
      return;
    }

    this.hasAssigned = true;
    this.#eleventyConfig = eleventyConfig;

    eleventyConfig.on("eleventy.before", beforeCallback);
    eleventyConfig.on("eleventy.after", afterCallback);

    eleventyConfig.on("eleventy.reset", () => {
      this.hasAssigned = false;
      beforeCallback(); // we run this on reset because the before callback will have disappeared (as the config reset)
    });
  }

  getFriendlyImageSource(imageSource) {
    if(Buffer.isBuffer(imageSource)) {
      return `<Buffer>`;
    }

    if(Util.isRemoteUrl(imageSource)) {
      return imageSource;
    }
    if(path.isAbsolute(imageSource)) {
      // convert back to relative url
      return TemplatePath.addLeadingDotSlash(path.relative(path.resolve("."), imageSource));
    }

    return TemplatePath.addLeadingDotSlash(imageSource);
  }

  log(message) {
    if(typeof this.#eleventyConfig?.logger?.logWithOptions !== "function") {
      return;
    }

    this.#eleventyConfig.logger.logWithOptions({
      message,
      type: "log",
      prefix: "[chobble/image]"
    });
  }
}
