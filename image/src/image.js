import fs from "node:fs";
import path from "node:path";
import { debuglog } from "node:util";

import { Fetch } from "@11ty/eleventy-fetch";
import sharp from "sharp";
import {
  cachedOutputSize,
  cacheImage,
  canReuseRemoteOutputs,
  recordInput,
} from "#image/caches.js";
import { getDefaults } from "#image/global-options.js";
import { convertFilePathToUrl, getFilename } from "#image/image-path.js";
import {
  createHashSync,
  getSortedObject,
  isPlainObject,
  isRemoteUrl,
} from "#image/util.js";

const debug = debuglog("chobble:image");
const debugAssets = debuglog("chobble:assets");

/** @type {Record<import("../types/index.d.ts").ImageFormat, import("../types/index.d.ts").ImageSourceType>} */
const MIME_TYPES = {
  jpeg: "image/jpeg",
  webp: "image/webp",
};

/**
 * @typedef {import("../types/index.d.ts").ImageFormat} ImageFormat
 * @typedef {import("../types/index.d.ts").ImageMetadata} ImageMetadata
 * @typedef {import("../types/index.d.ts").ImageOptions} ImageOptions
 * @typedef {import("../types/index.d.ts").ImageVariant} ImageVariant
 * @typedef {import("../types/index.d.ts").ResolvedImageOptions} ResolvedImageOptions
 * @typedef {Omit<ImageVariant, "size"> & { size?: number }} DraftVariant
 */

const HASH_OPTION_KEYS = [
  "sharpOptions",
  "sharpWebpOptions",
  "sharpPngOptions",
  "sharpJpegOptions",
  "sharpAvifOptions",
  "manualCacheKey",
].sort();

/** @param {string} filePath */
function readLocalHashSource(filePath) {
  // Intentionally re-read rather than caching to keep peak memory low.
  const fileContents = fs.readFileSync(filePath);
  const fileContentsPrefix = fileContents.slice(0, 1).toString().trim();
  if (fileContentsPrefix && fileContentsPrefix[0] !== "<") return fileContents;
  // Strip newlines on SVGs for cross-OS hash compatibility (Issue #122).
  const fileContentsStr = fileContents.toString();
  const firstFive = fileContentsStr.trim().slice(0, 5);
  return firstFive === "<svg " || firstFive === "<?xml"
    ? fileContentsStr.replace(/\r|\n/g, "")
    : fileContents;
}

/** @param {ResolvedImageOptions} options */
function buildHashOptions(options) {
  return Object.fromEntries(
    HASH_OPTION_KEYS.flatMap((key) => {
      const optionValue = options[key];
      if (optionValue === undefined) return [];
      return [
        [
          key,
          isPlainObject(optionValue)
            ? getSortedObject(optionValue)
            : optionValue,
        ],
      ];
    }),
  );
}

/**
 * @template {{ format: ImageFormat }} T
 * @param {T[]} files
 * @returns {Partial<Record<ImageFormat, T[]>>}
 */
function groupByFormat(files) {
  /** @type {Partial<Record<ImageFormat, T[]>>} */
  const byType = {};
  for (const file of files) {
    const bucket = byType[file.format];
    if (bucket) bucket.push(file);
    else byType[file.format] = [file];
  }
  return byType;
}

export default class Image {
  /** @type {Promise<Buffer> | string | Buffer | undefined} */
  #input;
  /** @type {Promise<ImageMetadata> | undefined} */
  #queuePromise;
  /** @type {string | undefined} */
  #computedHash;
  /** @type {import("#image/directory-manager.js").default | undefined} */
  #directoryManager;

  static LOG_PREFIX = "[chobble/image]";

  /**
   * @param {string | Buffer} src
   * @param {ImageOptions} [options]
   */
  constructor(src, options = {}) {
    if (!src) {
      throw new Error(
        "`src` is a required argument to the image processor (can be a String file path, String URL, or Buffer).",
      );
    }

    this.src = src;
    this.isRemoteUrl = typeof src === "string" && isRemoteUrl(src);

    /** @type {ResolvedImageOptions} */
    this.options = Object.assign({}, getDefaults(), options);

    if (this.isRemoteUrl && typeof src === "string") {
      /** @type {Record<string, unknown>} */
      this.cacheOptions = Object.assign(
        {
          type: "buffer",
          duration: "1d",
        },
        this.options.cacheOptions,
      );

      // v6.0.0 this now inherits eleventy-fetch option defaults
      this.assetCache = Fetch(src, this.cacheOptions);
    }
  }

  get isLocalFile() {
    return !this.isRemoteUrl && !Buffer.isBuffer(this.src);
  }

  // In memory cache is up front, handles promise de-duping from input (this does not use getHash)
  // Note: output cache is also in play below (uses getHash)
  getInMemoryCacheKey() {
    const opts = getSortedObject(this.options);

    opts.__originalSrc = this.src;

    if (this.isLocalFile && typeof this.src === "string") {
      opts.__originalSize = fs.statSync(this.src).size;
    }

    return JSON.stringify(opts, (_key, value) => {
      // allows `transform` functions to be truthy for in-memory key
      if (typeof value === "function") {
        return `<fn>${value.name || ""}`;
      }
      return value;
    });
  }

  /**
   * @param {number} originalWidth
   * @param {(string | number)[]} [widths]
   * @param {boolean} [allowUpscale]
   * @param {number} [minimumThreshold]
   * @returns {number[]}
   */
  static getValidWidths(
    originalWidth,
    widths = [],
    allowUpscale = false,
    minimumThreshold = 1,
  ) {
    // replace any falsy values with the original width
    const resolved = widths.map((width) =>
      !width || width === "auto" ? originalWidth : width,
    );

    // Convert strings to numbers, "400" (floats are not allowed in sharp)
    let valid = resolved.map((width) => Number.parseInt(String(width), 10));

    // Replace any larger-than-original widths with the original width if upscaling is not allowed.
    // This ensures that if a larger width has been requested, we're at least providing the closest
    // non-upscaled image that we can.
    if (!allowUpscale) {
      let lastWidthWasBigEnough = true; // first one is always valid
      valid = valid
        .sort((a, b) => a - b)
        .map((width) => {
          if (width > originalWidth) {
            if (lastWidthWasBigEnough) {
              return originalWidth;
            }
            return -1;
          }

          lastWidthWasBigEnough =
            originalWidth > Math.floor(width * minimumThreshold);

          return width;
        })
        .filter((width) => width > 0);
    }

    // Remove duplicates (e.g., if null happens to coincide with an explicit width
    // or a user passes in multiple duplicate values, or multiple larger-than-original
    // widths have resulted in the original width being included multiple times)
    valid = [...new Set(valid)];

    // sort ascending
    return valid.sort((a, b) => a - b);
  }

  /**
   * @param {ImageVariant[]} [files]
   * @returns {ImageMetadata}
   */
  #transformRawFiles(files = []) {
    const byType = groupByFormat(files);
    for (const list of Object.values(byType)) {
      // sort by width, ascending (for `srcset`)
      list.sort((a, b) => {
        return a.width - b.width;
      });
    }

    return byType;
  }

  get rawInput() {
    // internal cache
    if (!this.#input) {
      if (this.isRemoteUrl && this.assetCache) {
        // fetch remote image Buffer
        this.#input = this.assetCache.queue();
      } else {
        // this is a string
        this.#input = this.src;
      }
    }

    return this.#input;
  }

  getHash() {
    if (this.#computedHash) return this.#computedHash;
    const source =
      this.isLocalFile && typeof this.src === "string"
        ? [readLocalHashSource(this.src)]
        : this.isRemoteUrl && this.assetCache && this.cacheOptions
          ? [this.src, "ValidCache:true"]
          : [this.src];
    const hashObject = buildHashOptions(this.options);
    const base64hash = createHashSync(...source, JSON.stringify(hashObject));
    const truncated = base64hash.substring(0, this.options.hashLength);
    this.#computedHash = truncated;
    return truncated;
  }

  /**
   * @param {ImageFormat} outputFormat
   * @param {number} width
   * @param {number} height
   * @returns {DraftVariant}
   */
  getStat(outputFormat, width, height) {
    const outputFilename = getFilename(
      this.getHash(),
      String(this.src),
      width,
      outputFormat,
      this.options,
    );
    const url = convertFilePathToUrl(this.options.urlPath, outputFilename);

    const statEntry = {
      format: outputFormat,
      width: width,
      height: height,
      url: url,
      sourceType: MIME_TYPES[outputFormat],
      srcset: `${url} ${width}w`,
      filename: outputFilename,
      outputPath: path.join(this.options.outputDir, outputFilename),
    };

    return statEntry;
  }

  // https://jdhao.github.io/2019/07/31/image_rotation_exif_info/
  // Orientations 5 to 8 mean image is rotated ±90º (width/height are flipped)
  /** @param {number | undefined} orientation */
  needsRotation(orientation) {
    // Sharp's metadata API exposes undefined EXIF orientations >8 as 1 (normal) but check anyways
    return orientation !== undefined && orientation >= 5 && orientation <= 8;
  }

  /** @param {import("sharp").Metadata} metadata */
  getFullStats(metadata) {
    /** @type {DraftVariant[]} */
    const results = [];
    const outputFormats = new Set(this.options.formats);
    if (
      !outputFormats.size ||
      [...outputFormats].some((format) => !Object.hasOwn(MIME_TYPES, format))
    ) {
      throw new Error("Expected WebP or JPEG output formats.");
    }

    if (this.needsRotation(metadata.orientation)) {
      [metadata.height, metadata.width] = [metadata.width, metadata.height];
    }

    const widths = Image.getValidWidths(
      metadata.width,
      this.options.widths,
      metadata.format === "svg" && this.options.svgAllowUpscale,
      this.options.minimumThreshold,
    );
    for (const outputFormat of outputFormats) {
      for (const width of widths) {
        const height = Image.getAspectRatioHeight(metadata, width);
        results.push(this.getStat(outputFormat, width, height));
      }
    }

    return groupByFormat(results);
  }

  /**
   * @param {import("sharp").Sharp & { options: { width: number, height: number } }} sharpInstance
   * @param {{ width: number, height: number }} stat
   */
  static getDimensionsFromSharp(sharpInstance, stat) {
    const rawWidth = sharpInstance.options.width;
    const rawHeight = sharpInstance.options.height;
    const hasWidth = rawWidth > -1;
    const hasHeight = rawHeight > -1;
    if (!hasWidth && !hasHeight) return {};
    const width = hasWidth
      ? rawWidth
      : Image.getAspectRatioWidth(stat, rawHeight);
    const height = hasHeight
      ? rawHeight
      : Image.getAspectRatioHeight(stat, rawWidth);
    return { width, height, resized: true };
  }

  /**
   * @param {{ width: number, height: number }} originalDimensions
   * @param {number} newHeight
   */
  static getAspectRatioWidth(originalDimensions, newHeight) {
    return Math.floor(
      (newHeight * originalDimensions.width) / originalDimensions.height,
    );
  }

  /**
   * @param {{ width: number, height: number }} originalDimensions
   * @param {number} newWidth
   */
  static getAspectRatioHeight(originalDimensions, newWidth) {
    return Math.floor(
      (newWidth * originalDimensions.height) / originalDimensions.width,
    );
  }

  /**
   * @param {import("sharp").Sharp} sharpInputImage
   * @param {DraftVariant} stat
   */
  async #applyTransform(sharpInputImage, stat) {
    const transform = this.options.transform;
    if (!transform) {
      return { sharpInstance: undefined, stat, isTransformResize: false };
    }
    if (typeof transform !== "function") {
      throw new Error(
        `Expected \`function\` type in \`transform\` option. Received: ${transform}`,
      );
    }
    const sharpInstance = sharpInputImage.clone();
    await transform(sharpInstance, {
      width: stat.width,
      height: stat.height,
      format: stat.format,
    });
    const dims = Image.getDimensionsFromSharp(
      /** @type {import("sharp").Sharp & { options: { width: number, height: number } }} */ (
        sharpInstance
      ),
      stat,
    );
    const nextStat =
      dims.resized && dims.width && dims.height
        ? this.getStat(stat.format, dims.width, dims.height)
        : stat;
    return {
      sharpInstance,
      stat: nextStat,
      isTransformResize: nextStat !== stat,
    };
  }

  /**
   * @param {import("sharp").Sharp} sharpInstance
   * @param {DraftVariant} stat
   * @param {import("sharp").Metadata} sharpMetadata
   * @param {boolean} isTransformResize
   */
  #configureSharpInstance(
    sharpInstance,
    stat,
    sharpMetadata,
    isTransformResize,
  ) {
    sharpInstance.keepIccProfile();
    if (
      this.options.fixOrientation ||
      this.needsRotation(sharpMetadata.orientation)
    ) {
      sharpInstance.rotate();
    }
    const isUpscaledSvg =
      this.options.svgAllowUpscale && sharpMetadata.format === "svg";
    if (isTransformResize) return;
    if (stat.width >= sharpMetadata.width && !isUpscaledSvg) return;
    const resizeOptions = isUpscaledSvg
      ? { width: stat.width }
      : { width: stat.width, withoutEnlargement: true };
    sharpInstance.resize(resizeOptions);
  }

  /**
   * @param {import("sharp").Sharp} sharpInputImage
   * @param {import("sharp").Metadata} sharpMetadata
   * @param {string | Buffer} input
   * @param {boolean} reuseOutputs
   * @param {string} outputFormat
   * @param {DraftVariant} initialStat
   * @returns {Promise<ImageVariant>}
   */
  async #processVariant(
    sharpInputImage,
    sharpMetadata,
    input,
    reuseOutputs,
    outputFormat,
    initialStat,
  ) {
    const { sharpInstance, stat, isTransformResize } =
      await this.#applyTransform(sharpInputImage, initialStat);
    const size = reuseOutputs
      ? cachedOutputSize(stat.outputPath, input)
      : undefined;
    if (size !== undefined) return { ...stat, size };

    const instance = sharpInstance ?? sharpInputImage.clone();
    this.#configureSharpInstance(
      instance,
      stat,
      sharpMetadata,
      isTransformResize,
    );
    const sharpFormatOptions =
      outputFormat === "webp"
        ? this.options.sharpWebpOptions
        : this.options.sharpJpegOptions;
    if (
      Object.keys(sharpFormatOptions).length ||
      sharpMetadata.format !== outputFormat
    ) {
      instance.toFormat(stat.format, sharpFormatOptions);
    }
    this.#directoryManager?.createFromFile(stat.outputPath);
    debugAssets(`${Image.LOG_PREFIX} Writing %o`, stat.outputPath);
    const info = await instance.toFile(stat.outputPath);
    return { ...stat, size: info.size };
  }

  async resize() {
    const input = await this.rawInput;
    recordInput(input);
    const sharpInputImage = sharp(
      input,
      Object.assign({}, this.options.sharpOptions),
    );
    const sharpMetadata = await sharpInputImage.metadata();
    const fullStats = this.getFullStats(sharpMetadata);
    const reuseOutputs =
      this.options.useCache && canReuseRemoteOutputs(this.assetCache);
    const tasks = Object.entries(fullStats).flatMap(([outputFormat, entries]) =>
      entries.map((stat) =>
        this.#processVariant(
          sharpInputImage,
          sharpMetadata,
          input,
          reuseOutputs,
          outputFormat,
          stat,
        ),
      ),
    );
    return this.#transformRawFiles(await Promise.all(tasks));
  }

  // returns raw Promise
  /**
   * @param {import("p-queue").default} processingQueue
   * @param {import("#image/build-logger.js").default} buildLogger
   * @param {import("#image/directory-manager.js").default} directoryManager
   * @returns {Promise<ImageMetadata>}
   */
  queue(processingQueue, buildLogger, directoryManager) {
    if (this.#queuePromise) {
      return this.#queuePromise;
    }

    debug(
      "Processing %o (in-memory cache miss), options: %o",
      this.src,
      this.options,
    );

    this.#directoryManager = directoryManager;
    this.#queuePromise = /** @type {Promise<ImageMetadata>} */ (
      processingQueue.add(() => {
        buildLogger.log(
          `Processing ${buildLogger.getFriendlyImageSource(this.src)}`,
        );
        return this.resize();
      })
    );

    return this.#queuePromise;
  }

  // Factory to return from cache if available
  /**
   * @param {string | Buffer} src
   * @param {ImageOptions} [options]
   */
  static create(src, options = {}) {
    const img = new Image(src, options);
    return img.options.useCache ? cacheImage(img) : img;
  }
}
