import os from "node:os";

/**
 * Default image processing options.
 * Concurrency follows https://github.com/11ty/image/issues/258.
 * sharpPngOptions and sharpAvifOptions remain as hash inputs so filenames stay stable.
 * cacheOptions configures remote asset fetches via @11ty/eleventy-fetch.
 * minimumThreshold controls the smallest gap needed to emit an extra width
 * when the original image is smaller than the requested width (issues #184/#190).
 *
 * @returns {import("../types/index.d.ts").ResolvedImageOptions}
 */
export const getDefaults = () => ({
  widths: ["auto"],
  formats: ["webp", "jpeg"],
  concurrency: Math.min(Math.max(8, os.availableParallelism()), 16),
  urlPath: "/img/",
  outputDir: "img/",
  svgAllowUpscale: true,
  sharpOptions: {},
  sharpWebpOptions: {},
  sharpJpegOptions: {},
  sharpPngOptions: {},
  sharpAvifOptions: {},
  cacheOptions: {},
  filenameFormat: null,
  useCache: true,
  hashLength: 10,
  fixOrientation: false,
  minimumThreshold: 1.25,
  transform: undefined,
});
