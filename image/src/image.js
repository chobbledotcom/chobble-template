import fs from "node:fs";
import path from "node:path";
import { createDebug } from "obug";

import { createHashSync, isPlainObject } from "@11ty/eleventy-utils";
import { Fetch } from "@11ty/eleventy-fetch";

import sharp from "sharp";
import Util from "./util.js";
import ImagePath from "./image-path.js";

import { getDefaults } from "./global-options.js";
import { existsCache, memCache, diskCache } from "./caches.js";

const debug = createDebug("Eleventy:Image");
const debugAssets = createDebug("Eleventy:Assets");

const MIME_TYPES = {
  "jpeg": "image/jpeg",
  "webp": "image/webp",
  "png": "image/png",
  "svg": "image/svg+xml",
  "avif": "image/avif",
  "gif": "image/gif",
};

const FORMAT_ALIASES = {
  "jpg": "jpeg",
  // if you’re working from a mime type input, let’s alias it back to svg
  "svg+xml": "svg",
};

const ANIMATED_TYPES = [
  "webp",
  "gif",
];

const TRANSPARENCY_TYPES = [
  "avif",
  "png",
  "webp",
  "gif",
  "svg",
];

const MINIMUM_TRANSPARENCY_TYPES = [
  "png",
  "gif",
  "svg",
];

export default class Image {
  #input;
  #queue;
  #queuePromise;
  #buildLogger;
  #computedHash;
  #directoryManager;

  static LOG_PREFIX = "[chobble/image]";

  constructor(src, options = {}) {
    if(!src) {
      throw new Error("`src` is a required argument to the image processor (can be a String file path, String URL, or Buffer).");
    }

    this.src = src;
    this.isRemoteUrl = typeof src === "string" && Util.isRemoteUrl(src);

    this.options = Object.assign({}, getDefaults(), options);

    if(this.isRemoteUrl) {
      this.cacheOptions = Object.assign({
        type: "buffer",
        duration: "1d",
      }, this.options.cacheOptions);

      // v6.0.0 this now inherits eleventy-fetch option defaults
      this.assetCache = Fetch(src, this.cacheOptions);
    }
  }

  setQueue(queue) {
    this.#queue = queue;
  }

  setBuildLogger(buildLogger) {
    this.#buildLogger = buildLogger;
  }

  setDirectoryManager(manager) {
    this.#directoryManager = manager;
  }

  get directoryManager() {
    if(!this.#directoryManager) {
      throw new Error("Missing #directoryManager");
    }

    return this.#directoryManager;
  }

  get buildLogger() {
    if(!this.#buildLogger) {
      throw new Error("Missing #buildLogger. Call `setBuildLogger`");
    }
    return this.#buildLogger;
  }

  // In memory cache is up front, handles promise de-duping from input (this does not use getHash)
  // Note: output cache is also in play below (uses getHash)
  getInMemoryCacheKey() {
    let opts = Util.getSortedObject(this.options);

    opts.__originalSrc = this.src;

    if(this.isRemoteUrl) {
      opts.sourceUrl = this.src; // the source url
    } else if(Buffer.isBuffer(this.src)) {
      opts.sourceUrl = this.src.toString();
      opts.__originalSize = this.src.length;
    } else {
      // Important: do not cache this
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

  static getValidWidths(originalWidth, widths = [], allowUpscale = false, minimumThreshold = 1) {
    // replace any falsy values with the original width
    let valid = widths.map(width => !width || width === 'auto' ? originalWidth : width);

    // Convert strings to numbers, "400" (floats are not allowed in sharp)
    valid = valid.map(width => parseInt(width, 10));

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

  static getFormatsArray(formats, autoFormat, isAnimated, hasTransparency) {
    if(formats && formats.length) {
      if(typeof formats === "string") {
        formats = formats.split(",");
      }

      formats = formats.map(format => {
        if(autoFormat) {
          if((!format || format === "auto")) {
            format = autoFormat;
          }
        }

        if(FORMAT_ALIASES[format]) {
          return FORMAT_ALIASES[format];
        }
        return format;
      });

      if(isAnimated) {
        let validAnimatedFormats = formats.filter(f => ANIMATED_TYPES.includes(f));
        // override formats if a valid animated format is found, otherwise leave as-is
        if(validAnimatedFormats.length > 0) {
          debug("Filtering non-animated formats from output: from %o to %o", formats, validAnimatedFormats);
          formats = validAnimatedFormats;
        } else {
          debug("No animated output formats found for animated image, using original formats (may be a static image): %o", formats);
        }
      }

      if(hasTransparency) {
        let minimumValidTransparencyFormats = formats.filter(f => MINIMUM_TRANSPARENCY_TYPES.includes(f));
        // override formats if a valid animated format is found, otherwise leave as-is
        if(minimumValidTransparencyFormats.length > 0) {
          let validTransparencyFormats = formats.filter(f => TRANSPARENCY_TYPES.includes(f));
          debug("Filtering non-transparency-friendly formats from output: from %o to %o", formats, validTransparencyFormats);
          formats = validTransparencyFormats;
        } else {
          debug("At least one transparency-friendly output format of %o must be included if the source image has an alpha channel, skipping formatFiltering and using original formats: %o", MINIMUM_TRANSPARENCY_TYPES, formats);
        }
      }

      // Remove duplicates (e.g., if null happens to coincide with an explicit format
      // or a user passes in multiple duplicate values)
      formats = [...new Set(formats)];

      return formats;
    }

    return [];
  }

  #transformRawFiles(files = []) {
    let byType = {};
    for(let file of files) {
      if(!byType[file.format]) {
        byType[file.format] = [];
      }
      byType[file.format].push(file);
    }
    for(let type in byType) {
      // sort by width, ascending (for `srcset`)
      byType[type].sort((a, b) => {
        return a.width - b.width;
      });
    }

    return byType;
  }

  getSharpOptionsForFormat(format) {
    if(format === "webp") {
      return this.options.sharpWebpOptions;
    } else if(format === "jpeg") {
      return this.options.sharpJpegOptions;
    } else if(format === "png") {
      return this.options.sharpPngOptions;
    } else if(format === "avif") {
      return this.options.sharpAvifOptions;
    }
    return {};
  }

  get rawInput() {
    // internal cache
    if(!this.#input) {
      if(this.isRemoteUrl) {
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

    if(existsCache.exists(this.src)) {
      // This *is* a duplicate read but we intentionally don’t cache or reuse to reduce memory usage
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

    let hashObject = {};
    for(let key of keysToKeep) {
      if(this.options[key] === undefined) {
        continue;
      }

      // Object literals are sorted for stable hashes (see Util.getSortedObject);
      // primitives (e.g. a `manualCacheKey` number or string) are passed through as-is.
      if(isPlainObject(this.options[key])) {
        hashObject[key] = Util.getSortedObject(this.options[key]);
      } else {
        hashObject[key] = this.options[key];
      }
    }

    hashContents.push(JSON.stringify(hashObject));

    let base64hash = createHashSync(...hashContents);
    let truncated = base64hash.substring(0, this.options.hashLength);
    this.#computedHash = truncated;
    return truncated;
  }

  getStat(outputFormat, width, height) {
    let outputFilename = ImagePath.getFilename(this.getHash(), this.src, width, outputFormat, this.options);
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
  needsRotation(orientation) {
    // Sharp's metadata API exposes undefined EXIF orientations >8 as 1 (normal) but check anyways
    return orientation >= 5 && orientation <= 8;
  }

  isAnimated(metadata) {
    // sharp options have animated image support enabled
    if(!this.options?.sharpOptions?.animated) {
      return false;
    }

    let isAnimationFriendlyFormat = ANIMATED_TYPES.includes(metadata.format);
    if(!isAnimationFriendlyFormat) {
      return false;
    }

    if(metadata?.pages) {
      // input has multiple pages: https://sharp.pixelplumbing.com/api-input#metadata
      // this is *unknown* when not called from `resize` (limited metadata available)
      return metadata?.pages > 1;
    }

    // Best guess
    return isAnimationFriendlyFormat;
  }

  // metadata so far: width, height, format
  // src is used to calculate the output file names
  getFullStats(metadata) {
    let results = [];
    let isImageAnimated = this.isAnimated(metadata) && Array.isArray(this.options.formatFiltering) && this.options.formatFiltering.includes("animated");
    let hasAlpha = metadata.hasAlpha && Array.isArray(this.options.formatFiltering) && this.options.formatFiltering.includes("transparent");
    let outputFormats = Image.getFormatsArray(this.options.formats, metadata.format, isImageAnimated, hasAlpha);

    if (this.needsRotation(metadata.orientation)) {
      [metadata.height, metadata.width] = [metadata.width, metadata.height];
    }

    if(metadata.pageHeight) {
      // When the { animated: true } option is provided to sharp, animated
      // image formats like gifs or webp will have an inaccurate `height` value
      // in their metadata which is actually the height of every single frame added together.
      // In these cases, the metadata will contain an additional `pageHeight` property which
      // is the height that the image should be displayed at.
      metadata.height = metadata.pageHeight;
    }

    let widths = Image.getValidWidths(metadata.width, this.options.widths, metadata.format === "svg" && this.options.svgAllowUpscale, this.options.minimumThreshold);
    for(let outputFormat of outputFormats) {
      for(let width of widths) {
        let height = Image.getAspectRatioHeight(metadata, width);
        results.push(this.getStat(outputFormat, width, height));
      }
    }

    return this.#transformRawFiles(results);
  }

  static getDimensionsFromSharp(sharpInstance, stat) {
    let dims = {};
    if(sharpInstance.options.width > -1) {
      dims.width = sharpInstance.options.width;
      dims.resized = true;
    }
    if(sharpInstance.options.height > -1) {
      dims.height = sharpInstance.options.height;
      dims.resized = true;
    }

    if(dims.width || dims.height) {
      if(!dims.width) {
        dims.width = Image.getAspectRatioWidth(stat, dims.height);
      }
      if(!dims.height) {
        dims.height = Image.getAspectRatioHeight(stat, dims.width);
      }
    }

    return dims;
  }

  static getAspectRatioWidth(originalDimensions, newHeight) {
    return Math.floor(newHeight * originalDimensions.width / originalDimensions.height);
  }

  static getAspectRatioHeight(originalDimensions, newWidth) {
    return Math.floor(newWidth * originalDimensions.height / originalDimensions.width);
  }

  isOutputCached(targetFile, sourceInput) {
    if(!this.options.useCache) {
      return false;
    }

    // last cache was a miss, so we must write to disk
    if(this.assetCache && !this.assetCache.wasLastFetchCacheHit()) {
      return false;
    }

    return diskCache.isCached(targetFile, sourceInput);
  }

  async resize() {
    // Hand Sharp the local path directly. Only remote inputs need buffering.
    let input = await this.rawInput;
    // v7.0.0: `failOnError: false` default removed here (was removed in upstream sharp v0.35)
    // Use `failOn` sharp option instead, which defaults to "warning"
    // Ref: https://github.com/lovell/sharp/blob/1533bf995acda779313fc178d2b9d46791349961/lib/index.d.ts#L915
    let sharpInputImage = sharp(input, Object.assign({}, this.options.sharpOptions));

    // Must find the image format from the metadata
    // File extensions lie or may not be present in the src url!
    let sharpMetadata = await sharpInputImage.metadata();

    let outputFilePromises = [];

    let fullStats = this.getFullStats(sharpMetadata);

    for(let outputFormat in fullStats) {
      for(let stat of fullStats[outputFormat]) {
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
          let dims = Image.getDimensionsFromSharp(sharpInstance, stat);
          if(dims.resized) {
            isTransformResize = true;

            // Overwrite current `stat` object with new sizes and file names
            stat = this.getStat(stat.format, dims.width, dims.height);
          }
        }

        // A crop can change the dimensions and filename. Resolve both before
        // looking up the output, even when no pixels need to be written.
        if(this.isOutputCached(stat.outputPath, input)) {
          stat.size = fs.statSync(stat.outputPath).size;
          outputFilePromises.push(Promise.resolve(stat));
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
            let resizeOptions = {
              width: stat.width
            };

            if(sharpMetadata.format !== "svg" || !this.options.svgAllowUpscale) {
              resizeOptions.withoutEnlargement = true;
            }

            sharpInstance.resize(resizeOptions);
          }
        }

        let sharpFormatOptions = this.getSharpOptionsForFormat(outputFormat);
        let hasFormatOptions = Object.keys(sharpFormatOptions).length > 0;
        if(hasFormatOptions || outputFormat && sharpMetadata.format !== outputFormat) {
          // https://github.com/lovell/sharp/issues/3680
          // Fix heic regression in sharp 0.33
          if(outputFormat === "heic" && !sharpFormatOptions.compression) {
            sharpFormatOptions.compression = "av1";
          }
          sharpInstance.toFormat(outputFormat, sharpFormatOptions);
        }

        this.directoryManager.createFromFile(stat.outputPath);

        debugAssets(Image.LOG_PREFIX + " Writing %o", stat.outputPath);

        outputFilePromises.push(
          sharpInstance.toFile(stat.outputPath)
            .then(info => {
              stat.size = info.size;
              return stat;
            })
        );
      }
    }

    return Promise.all(outputFilePromises).then(files => this.#transformRawFiles(files));
  }

  // returns raw Promise
  queue() {
    if(!this.#queue) {
      return Promise.reject(new Error("Missing #queue."));
    }

    if(this.#queuePromise) {
      return this.#queuePromise;
    }

    debug("Processing %o (in-memory cache miss), options: %o", this.src, this.options);

    this.#queuePromise = this.#queue.add(() => {
      this.buildLogger.log(`Processing ${this.buildLogger.getFriendlyImageSource(this.src)}`);
      return this.resize();
    });

    return this.#queuePromise;
  }

  // Factory to return from cache if available
  static create(src, options = {}) {
    let img = new Image(src, options);

    // use resolved options for this
    if(!img.options.useCache) {
      return img;
    }

    let key = img.getInMemoryCacheKey();
    let cached = memCache.get(key, true);
    if(cached) {
      return cached;
    }

    memCache.add(key, img);

    return img;
  }
}
