import fs from "node:fs";
import path from "node:path";
import { parseFrontMatter } from "@chobble/engine/front-matter";
import { globSync } from "tinyglobby";
import { BLOCK_EXAMPLES } from "#utils/block-schema.js";
import { log } from "#utils/console.js";
import { pluralize } from "#utils/fp/array.js";

const IMAGE_PATTERN = /\.(jpg|jpeg|png|gif|webp|svg)$/i;

/**
 * Matches an image reference in raw source text: a path under images/, or a
 * bare filename with an image extension. Stops at whitespace, closing
 * parentheses, and quotes so Markdown links and quoted HTML attributes yield
 * the filename they name. References live in YAML frontmatter (block fields,
 * thumbnails), Markdown bodies, and template attributes alike.
 */
const IMAGE_REF_PATTERN =
  /\/?images\/[^\s)'"]+|[^\s/'"(]+\.(?:jpg|jpeg|png|gif|webp|svg)/gi;

// Site data supplies the logo. Descriptions in alt-tags.json aren't usage.
const SOURCES = ["**/*.{md,html,liquid}", "_data/site.json"];

/** @param {string} source */
const imageNames = (source) =>
  Array.from(source.matchAll(IMAGE_REF_PATTERN), ([ref]) => path.basename(ref));

/** @param {import("#lib/types").UserConfig} eleventyConfig */
export const configureUnusedImages = (eleventyConfig) => {
  /** @param {string} input */
  const usedImages = (input) => {
    const files = globSync(SOURCES, { cwd: input });
    const names = files.flatMap((file) => {
      const source = fs.readFileSync(path.join(input, file), "utf8");
      // The gallery gets its blocks from the schema, not the page's YAML.
      if (
        source.includes("block_gallery") &&
        parseFrontMatter(source).data.block_gallery
      ) {
        const examples = imageNames(JSON.stringify(BLOCK_EXAMPLES));
        return imageNames(source).concat(examples);
      }
      return imageNames(source);
    });
    return new Set(names);
  };

  /** @param {string[]} unused */
  const report = (unused) => {
    if (unused.length === 0) {
      log("\n✅ All images in /src/images/ are being used!");
      return;
    }
    log("\n📸 Unused Images Report:");
    log("========================");
    for (const image of unused) log(`❌ ${image}`);
    log(`\nFound ${pluralize("unused image")(unused.length)} in /src/images/`);
  };

  /** @param {{ dir: { input: string } }} event */
  const checkImages = ({ dir: { input } }) => {
    const imagesDir = path.join(input, "images");
    if (!fs.existsSync(imagesDir)) {
      log("No images directory found.");
      return;
    }

    const images = fs
      .readdirSync(imagesDir)
      .filter((file) => IMAGE_PATTERN.test(file));
    if (!images.length) {
      log("No images found in /src/images/");
      return;
    }

    const used = usedImages(input);
    report(images.filter((name) => !used.has(name)));
  };

  eleventyConfig.on("eleventy.after", checkImages);
};
