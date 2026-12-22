import fs from "node:fs";
import path from "node:path";
import { SRC_DIR } from "#lib/paths.js";
import { frozenSet } from "#utils/fp/set.js";

const ADD_COLLECTION = /\.addCollection\(\s*"([^"]+)"/g;
const TAG_ARRAY = /"?tags"?\s*:\s*\[\s*"([^"]+)"\s*\]/g;
const TAG_STRING = /"?tags"?\s*:\s*"([^"]+)"/g;
const DOT_ACCESS = /collections\.([a-zA-Z_][\w-]*)/g;
const BRACKET_ACCESS = /collections\[(["'])([^\r\n]+?)\1\]/g;

/** @param {string} source @param {RegExp} pattern */
const captures = (source, pattern) =>
  Array.from(source.matchAll(pattern), (match) => match[match.length - 1]);

/** @param {import("#lib/types").UserConfig} eleventyConfig */
export const configureCollectionValidation = (
  eleventyConfig,
  srcDir = SRC_DIR,
) => {
  eleventyConfig.on("eleventy.before", () => {
    const files = fs.readdirSync(srcDir, {
      recursive: true,
      withFileTypes: true,
    });
    /** @param {RegExp} pattern @param {(source: string, file: string) => string[]} extract */
    const scanCollectionFiles = (pattern, extract) =>
      files.flatMap((entry) => {
        if (!pattern.test(entry.name) || entry.isDirectory()) return [];
        const file = path.join(entry.parentPath, entry.name);
        return extract(fs.readFileSync(file, "utf8"), file);
      });

    const names = scanCollectionFiles(/\.(js|json)$/, (source, file) => [
      ...(file.endsWith(".js") ? captures(source, ADD_COLLECTION) : []),
      ...captures(source, TAG_ARRAY),
      ...captures(source, TAG_STRING),
    ]);
    // Liquid exposes size and length on the collection object itself.
    const known = frozenSet(["all", "size", "length", ...names]);
    const violations = scanCollectionFiles(/\.(html|liquid)$/, (source, file) =>
      source
        .split("\n")
        .flatMap((line, i) =>
          [
            ...captures(line, DOT_ACCESS),
            ...captures(line, BRACKET_ACCESS),
          ].flatMap((key) =>
            known.has(key)
              ? []
              : [
                  `  - ${path.relative(srcDir, file)}:${i + 1} → collections.${key}`,
                ],
          ),
        ),
    );
    if (violations.length) {
      throw new Error(
        "Unregistered collection references found:\n" +
          `${violations.join("\n")}\n\nRegister via addCollection() or fix the typo.`,
      );
    }
  });
};
