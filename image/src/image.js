import fs from "node:fs";
import path from "node:path";
import { debuglog } from "node:util";

import Util, { createHashSync, isPlainObject } from "#image/util.js";
import { Fetch } from "@11ty/eleventy-fetch";

import sharp from "sharp";
import ImagePath from "#image/image-path.js";

import { getDefaults } from "#image/global-options.js";
import { cacheImage, cachedOutputSize, canReuseRemoteOutputs, recordInput } from "#image/caches.js";

const debug = debuglog("chobble:image");
const debugAssets = debuglog("chobble:assets");

/** @type {Record<import("../types/index.d.ts").ImageFormat, import("../types/index.d.ts").ImageSourceType>} */
const MIME_TYPES = {
  "jpeg": "image/jpeg",
  "webp": "image/webp",
};

/**
 * @typedef {import("../types/index.d.ts").ImageFormat} ImageFormat
 * @typedef {import("../types/index.d.ts").ImageMetadata} ImageMetadata
 * @typedef {import("../types/index.d.ts").ImageOptions} ImageOptions
 * @typedef {import("../types/index.d.ts").ImageVariant} ImageVariant
 * @typedef {import("../types/index.d.ts").ResolvedImageOptions} ResolvedImageOptions
 * @typedef {Omit<ImageVariant, "size"> & { size?: number }} DraftVariant
 */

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
    if(!src) {
      throw new Error("`src` is a required argument to the image processor (can be a String file path, String URL, or Buffer).");
    }

    this.src = src;
    this.isRemoteUrl = typeof src === "string" && Util.isRemoteUrl(src);

    /** @type {ResolvedImageOptions} */
    this.options = Object.assign({}, getDefaults(), options);

    if(this.isRemoteUrl && typeof src === "string") {
      /** @type {Record<string, unknown>} */
      this.cacheOptions = Object.assign({
        type: "buffer",
        duration: "1d",
      }, this.options.cacheOptions);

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
    /** @type {Record<string, unknown>} */
    let opts = Util.getSortedObject(this.options);

    opts.__originalSrc = this.src;

    if(this.isLocalFile && typeof this.src === "string") {
      opts.__originalSize = fs.statSync(this.src).size;
    }

    return JSON.stringify(opts, function(key, value) {
      // allows `transform` functions to be truthy for in-memory key
      if (typeof value === "function") {
        return "<fn>" + (value.name || "");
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
  static getValidWidths(originalWidth, widths = [], allowUpscale = false, minimumThreshold = 1) {
    // replace any falsy values with the original width
    let resolved = widths.map(width => !width || width === 'auto' ? originalWidth : width);

    // Convert strings to numbers, "400" (floats are not allowed in sharp)
    let valid = resolved.map(width => parseInt(String(width), 10));

    // Replace any larger-than-original widths with the original width if upscaling is not allowed.
    // This ensures that if a larger width has been requested, we're at least providing the closest
    // non-upscaled image that we can.
    if (!allowUpscale) {
      let lastWidthWasBigEnough = true; // first one is always valid
      valid = valid.sort((a, b) => a - b).map(width => {
        if(width > originalWidth) {
          if(lastWidthWasBigEnough) {
            return originalWidth;
          }
          return -1;
        }

        lastWidthWasBigEnough = originalWidth > Math.floor(width * minimumThreshold);

        return width;
      }).filter(width => width > 0);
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
    for(let list of Object.values(byType)) {
      // sort by width, ascending (for `srcset`)
      list.sort((a, b) => {
        return a.width - b.width;
      });
    }

    return byType;
  }

  get rawInput() {
    // internal cache
    if(!this.#input) {
      if(this.isRemoteUrl && this.assetCache) {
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
    if (this.#computedHash) {
      return this.#computedHash;
    }

    let hashContents = [];

    if(this.isLocalFile && typeof this.src === "string") {
      // This *is* a duplicate read but we intentionally don’t cache or reuse to reduce memory usage
      /** @type {Buffer | string} */
      let fileContents = fs.readFileSync(this.src);

      // If the file starts with whitespace or the '<' character, it might be SVG.
      // Otherwise, skip the expensive buffer.toString() call
      // (no point in unicode encoding a binary file)
      let fileContentsPrefix = fileContents?.slice(0, 1)?.toString()?.trim();
      if (!fileContentsPrefix || fileContentsPrefix[0] == "<") {
        // remove all newlines for hashing for better cross-OS hash compatibility (Issue #122)
        let fileContentsStr = fileContents.toString();
        let firstFour = fileContentsStr.trim().slice(0, 5);
        if(firstFour === "<svg " || firstFour === "<?xml") {
          fileContents = fileContentsStr.replace(/\r|\n/g, '');
        }
      }

      hashContents.push(fileContents);
    } else {
      // probably a remote URL
      hashContents.push(this.src);

      // `useCacheValidityInHash` was removed in v6.0.0, but we’ll keep this as part of the hash to maintain consistent hashes across versions
      if(this.isRemoteUrl && this.assetCache && this.cacheOptions) {
        hashContents.push(`ValidCache:true`);
      }
    }

    // We ignore all keys not relevant to the file processing/output (including `widths`, which is a suffix added to the filename)
    // e.g. `widths: [300]` and `widths: [300, 600]`, with all else being equal the 300px output of each should have the same hash
    let keysToKeep = [
      "sharpOptions",
      "sharpWebpOptions",
      "sharpPngOptions",
      "sharpJpegOptions",
      "sharpAvifOptions",
      "manualCacheKey"
    ].sort();

    /** @type {Record<string, unknown>} */
    let hashObject = {};
    for(let key of keysToKeep) {
      let optionValue = this.options[key];
      if(optionValue === undefined) {
        continue;
      }

      // Object literals are sorted for stable hashes (see Util.getSortedObject);
      // primitives (e.g. a `manualCacheKey` number or string) are passed through as-is.
      if(isPlainObject(optionValue)) {
        hashObject[key] = Util.getSortedObject(optionValue);
      } else {
        hashObject[key] = optionValue;
      }
    }

    hashContents.push(JSON.stringify(hashObject));

    let base64hash = createHashSync(...hashContents);
    let truncated = base64hash.substring(0, this.options.hashLength);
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
    let outputFilename = ImagePath.getFilename(this.getHash(), String(this.src), width, outputFormat, this.options);
    let url = ImagePath.convertFilePathToUrl(this.options.urlPath, outputFilename);

    let statEntry = {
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
    let results = [];
    const outputFormats = new Set(this.options.formats);
    if(!outputFormats.size || [...outputFormats].some(format => !Object.hasOwn(MIME_TYPES, format))) {
      throw new Error("Expected WebP or JPEG output formats.");
    }

    if (this.needsRotation(metadata.orientation)) {
      [metadata.height, metadata.width] = [metadata.width, metadata.height];
    }

    let widths = Image.getValidWidths(metadata.width, this.options.widths, metadata.format === "svg" && this.options.svgAllowUpscale, this.options.minimumThreshold);
    for(let outputFormat of outputFormats) {
      for(let width of widths) {
        let height = Image.getAspectRatioHeight(metadata, width);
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
    /** @type {{ width?: number, height?: number, resized?: boolean }} */
    let dims = {};
    for (const axis of /** @type {const} */ (["width", "height"])) {
      const value = sharpInstance.options[axis];
      if (value > -1) {
        dims[axis] = value;
        dims.resized = true;
      }
    }

    if(dims.width || dims.height) {
      if(!dims.width && dims.height) {
        dims.width = Image.getAspectRatioWidth(stat, dims.height);
      }
      if(!dims.height && dims.width) {
        dims.height = Image.getAspectRatioHeight(stat, dims.width);
      }
    }

    return dims;
  }

  /**
   * @param {{ width: number, height: number }} originalDimensions
   * @param {number} newHeight
   */
  static getAspectRatioWidth(originalDimensions, newHeight) {
    return Math.floor(newHeight * originalDimensions.width / originalDimensions.height);
  }

  /**
   * @param {{ width: number, height: number }} originalDimensions
   * @param {number} newWidth
   */
  static getAspectRatioHeight(originalDimensions, newWidth) {
    return Math.floor(newWidth * originalDimensions.height / originalDimensions.width);
  }

  async resize() {
    // Hand Sharp the local path directly. Only remote inputs need buffering.
    let input = await this.rawInput;
    // Count every processed input independently of disk output reuse (e.g. cold remote fetches).
    recordInput(input);
    // v7.0.0: `failOnError: false` default removed here (was removed in upstream sharp v0.35)
    // Use `failOn` sharp option instead, which defaults to "warning"
    // Ref: https://github.com/lovell/sharp/blob/1533bf995acda779313fc178d2b9d46791349961/lib/index.d.ts#L915
    let sharpInputImage = sharp(input, Object.assign({}, this.options.sharpOptions));

    // Must find the image format from the metadata
    // File extensions lie or may not be present in the src url!
    let sharpMetadata = await sharpInputImage.metadata();

    /** @type {Array<Promise<ImageVariant> | ImageVariant>} */
    let outputFilePromises = [];

    let fullStats = this.getFullStats(sharpMetadata);
    const reuseOutputs = this.options.useCache && canReuseRemoteOutputs(this.assetCache);

    for(let [outputFormat, entries] of Object.entries(fullStats)) {
      for(let stat of entries) {
        let sharpInstance;
        let transform = this.options.transform;
        let isTransformResize = false;

        if(transform) {
          if(typeof transform !== "function") {
            throw new Error("Expected `function` type in `transform` option. Received: " + transform);
          }

          // Only expose the stable, target-resize fields. Other `stat` entries
          // (url, srcset, filename, outputPath) are computed from the pre-transform
          // width and would be stale here — `getStat()` is re-run after the transform.
          sharpInstance = sharpInputImage.clone();
          await transform(sharpInstance, {
            width: stat.width,
            height: stat.height,
            format: stat.format,
          });

          // Resized in a transform (maybe for a crop)
          let dims = Image.getDimensionsFromSharp(
            /** @type {import("sharp").Sharp & { options: { width: number, height: number } }} */ (sharpInstance),
            stat,
          );
          if(dims.resized && dims.width && dims.height) {
            isTransformResize = true;

            // Overwrite current `stat` object with new sizes and file names
            stat = this.getStat(stat.format, dims.width, dims.height);
          }
        }

        // A crop can change the dimensions and filename. Resolve both before
        // looking up the output, even when no pixels need to be written.
        const size = reuseOutputs ? cachedOutputSize(stat.outputPath, input) : undefined;
        if(size !== undefined) {
          outputFilePromises.push({ ...stat, size });
          continue;
        }

        sharpInstance ??= sharpInputImage.clone();
        // https://github.com/11ty/image/issues/244
        sharpInstance.keepIccProfile();

        // Output images do not include orientation metadata (https://github.com/11ty/image/issues/52)
        // Use sharp.rotate to bake orientation into the image (https://github.com/lovell/sharp/blob/v0.32.6/docs/api-operation.md#rotate):
        // > If no angle is provided, it is determined from the EXIF data. Mirroring is supported and may infer the use of a flip operation.
        // > The use of rotate without an angle will remove the EXIF Orientation tag, if any.
        if(this.options.fixOrientation || this.needsRotation(sharpMetadata.orientation)) {
          sharpInstance.rotate();
        }

        if(!isTransformResize) {
          if(stat.width < sharpMetadata.width || (this.options.svgAllowUpscale && sharpMetadata.format === "svg")) {
            /** @type {import("sharp").ResizeOptions} */
            let resizeOptions = {
              width: stat.width
            };

            if(sharpMetadata.format !== "svg" || !this.options.svgAllowUpscale) {
              resizeOptions.withoutEnlargement = true;
            }

            sharpInstance.resize(resizeOptions);
          }
        }

        const sharpFormatOptions = outputFormat === "webp" ? this.options.sharpWebpOptions : this.options.sharpJpegOptions;
        if(Object.keys(sharpFormatOptions).length || sharpMetadata.format !== outputFormat) {
          sharpInstance.toFormat(stat.format, sharpFormatOptions);
        }

        this.#directoryManager?.createFromFile(stat.outputPath);

        debugAssets(Image.LOG_PREFIX + " Writing %o", stat.outputPath);

        const finalizedStat = stat;
        outputFilePromises.push(
          sharpInstance.toFile(stat.outputPath)
            .then(info => ({ ...finalizedStat, size: info.size }))
        );
      }
    }

    return Promise.all(outputFilePromises).then(files => this.#transformRawFiles(files));
  }

  // returns raw Promise
  /**
   * @param {import("p-queue").default} processingQueue
   * @param {import("#image/build-logger.js").default} buildLogger
   * @param {import("#image/directory-manager.js").default} directoryManager
   * @returns {Promise<ImageMetadata>}
   */
  queue(processingQueue, buildLogger, directoryManager) {
    if(this.#queuePromise) {
      return this.#queuePromise;
    }

    debug("Processing %o (in-memory cache miss), options: %o", this.src, this.options);

    this.#directoryManager = directoryManager;
    this.#queuePromise = /** @type {Promise<ImageMetadata>} */ (processingQueue.add(() => {
      buildLogger.log(`Processing ${buildLogger.getFriendlyImageSource(this.src)}`);
      return this.resize();
    }));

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
