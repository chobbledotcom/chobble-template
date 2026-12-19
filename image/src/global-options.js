import os from "node:os";

export const getDefaults = () => ({
  widths: ["auto"],
  formats: ["webp", "jpeg"], // "png", "svg", "avif"

  formatFiltering: ["transparent", "animated"],

  // Via https://github.com/11ty/image/issues/258
  concurrency: Math.min(Math.max(8, os.availableParallelism()), 16),

  urlPath: "/img/",
  outputDir: "img/",

  svgAllowUpscale: true,
  sharpOptions: {}, // options passed to the Sharp constructor
  sharpWebpOptions: {}, // options passed to the Sharp webp output method
  sharpPngOptions: {}, // options passed to the Sharp png output method
  sharpJpegOptions: {}, // options passed to the Sharp jpeg output method
  sharpAvifOptions: {}, // options passed to the Sharp avif output method

  cacheOptions: {}, // Remote assets via eleventy-fetch
  filenameFormat: null,
  useCache: true,
  hashLength: 10, // Truncates the hash to this length

  fixOrientation: false, // always rotate images to ensure correct orientation

  // When the original width is smaller than the desired output width, this is the minimum size difference
  // between the next smallest image width that will generate one extra width in the output.
  // e.g. when using `widths: [400, 800]`, the source image would need to be at least (400 * 1.25 =) 500px wide
  // to generate two outputs (400px, 500px). If the source image is less than 500px, only one output will
  // be generated (400px).
  // Read more at https://github.com/11ty/image/issues/184 and https://github.com/11ty/image/pull/190
  minimumThreshold: 1.25,

  transform: undefined,
});
