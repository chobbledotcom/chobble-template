import getConfig from "#data/config.js";

// Path prefix for deployments that serve the site from a subdirectory
// (e.g. a static host serving it at /chobble-template/). The engine
// rewrites rendered URLs; templates and frontend code read `pathPrefix`.
const PATH_PREFIX = process.env.PATH_PREFIX || "/";

import { configureJsBundler } from "#build/js-bundler.js";
import { configureDocsReferences } from "#collections/docs-references.js";
import { compileScss } from "#build/scss.js";
import { configureGuides } from "#collections/guides.js";
import { configureNavigation } from "#collections/navigation.js";
import { configureNews } from "#collections/news.js";
import { configureProducts } from "#collections/products.js";
import { configureReviews } from "#collections/reviews.js";
import { configureBlocks } from "#eleventy/blocks.js";
import { configureBreadcrumbs } from "#eleventy/breadcrumbs.js";
import { configureCollectionLookup } from "#eleventy/collection-lookup.js";
import { configureFileUtils } from "#eleventy/file-utils.js";
import { configureFilters } from "#eleventy/filters.js";
import { createHtmlTransform } from "#eleventy/html-transform.js";
import { configureScreenshots } from "#eleventy/screenshots.js";
import { configureStyleBundle } from "#eleventy/style-bundle.js";
import { configureCollectionValidation } from "#eleventy/validate-collections.js";
import { configureVideo } from "#eleventy/video.js";
import { configureIconify } from "#media/iconify.js";
import { configureImages, processAndWrapImage } from "#media/image.js";
import { configureUnusedImages } from "#media/unused-images.js";

/** Site subsystems in registration order. */
const CONFIGURATORS = [
  configureBlocks,
  configureBreadcrumbs,
  configureCollectionLookup,
  configureFilters,
  configureFileUtils,
  configureGuides,
  configureDocsReferences,
  configureImages,
  configureIconify,
  configureNavigation,
  configureNews,
  configureProducts,
  configureReviews,
  configureScreenshots,
  configureStyleBundle,
  configureUnusedImages,
  configureVideo,
  configureJsBundler,
];

/** @param {import("#lib/types").UserConfig} eleventyConfig */
export default async function (eleventyConfig) {
  eleventyConfig.addWatchTarget("./src/**/*");
  eleventyConfig.stylesheet = {
    name: "css/design-system-bundle",
    compile: compileScss,
  };
  eleventyConfig.liquidCache = !getConfig().disable_liquid_cache;
  eleventyConfig.transformHtml = createHtmlTransform(processAndWrapImage);
  eleventyConfig
    .addPassthroughCopy("src/assets")
    .addPassthroughCopy("src/files")
    .addPassthroughCopy("src/images")
    .addPassthroughCopy({ "src/assets/favicon/*": "/" });

  // Static analysis: validates template collection references before build
  configureCollectionValidation(eleventyConfig);

  eleventyConfig.addGlobalData("pathPrefix", PATH_PREFIX);

  for (const configure of CONFIGURATORS) {
    await configure(eleventyConfig);
  }

  return {
    dir: { input: "src", output: "_site", layouts: "_layouts" },
    pathPrefix: PATH_PREFIX,
  };
}
