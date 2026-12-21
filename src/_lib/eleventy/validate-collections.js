/**
 * Build-time validation of collection references.
 *
 * Ensures every `collections.foo` or `collections["foo"]` referenced in
 * templates corresponds to a registered Eleventy collection. Catches typos
 * and references to non-existent collections that would silently return
 * undefined at build time.
 *
 * Uses static analysis to discover both registered collection names
 * (from addCollection calls and directory data tags) and template
 * references (from .html and .liquid files). Runs before the build
 * starts so errors are caught early.
 */
import fs from "node:fs";
import path from "node:path";
import { SRC_DIR } from "#lib/paths.js";
import { frozenSet } from "#utils/fp/set.js";

/** Liquid properties that look like collection names but are not */
const IGNORED_PROPERTIES = frozenSet(["size", "length"]);

/** Match literal names without executing directory modules. */
const ADD_COLLECTION_PATTERN = /\.addCollection\(\s*["']([^"']+)["']/g;
const TAG_ARRAY_PATTERN = /\btags\b["']?\s*:\s*\[([^\]]*)\]/g;
const TAG_STRING_PATTERN = /\btags\b["']?\s*:\s*["']([^"']+)["']/g;
const TAG_ELEMENT_PATTERN = /["']([^"']+)["']/g;

/** Match collections.NAME (dot notation) in templates */
const DOT_ACCESS_PATTERN = /collections\.([a-zA-Z_][\w-]*)/g;

/** Match collections["NAME"] (bracket notation) in templates */
const BRACKET_ACCESS_PATTERN = /collections\["([^"]+)"\]/g;

const TEMPLATE_EXTENSIONS = frozenSet([".html", ".liquid"]);

/**
 * Recursively collect all files matching a predicate.
 * @param {string} dir
 * @param {(name: string) => boolean} predicate
 * @returns {string[]}
 */
const collectFiles = (dir, predicate) =>
  fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) return collectFiles(fullPath, predicate);
    return predicate(entry.name) ? [fullPath] : [];
  });

/** @param {string} source @param {RegExp} pattern */
const captures = (source, pattern) =>
  Array.from(source.matchAll(pattern), (match) => match[1]);

/** @param {string} srcDir */
export const collectionConfigPath = (srcDir) =>
  path.join(path.dirname(srcDir), ".eleventy.js");

/** @param {string} srcDir */
export const buildRegisteredNames = (srcDir) => {
  const config = collectionConfigPath(srcDir);
  const registrations = fs.existsSync(config)
    ? captures(fs.readFileSync(config, "utf-8"), ADD_COLLECTION_PATTERN)
    : [];
  const files = collectFiles(srcDir, (name) => /\.js(?:on)?$/.test(name));
  const names = files.flatMap((file) => {
    const source = fs.readFileSync(file, "utf-8");
    return [
      ...(file.endsWith(".js") ? captures(source, ADD_COLLECTION_PATTERN) : []),
      ...captures(source, TAG_STRING_PATTERN).flatMap((tags) =>
        tags.split(","),
      ),
      ...captures(source, TAG_ARRAY_PATTERN).flatMap((list) =>
        captures(list, TAG_ELEMENT_PATTERN),
      ),
    ];
  });
  return frozenSet(["all", ...registrations, ...names]);
};

/**
 * Find all template collection references that are not registered.
 * @param {string} srcDir
 * @param {ReadonlySet<string>} registeredNames
 */
const findViolations = (srcDir, registeredNames) =>
  collectFiles(srcDir, (name) =>
    TEMPLATE_EXTENSIONS.has(path.extname(name)),
  ).flatMap((filePath) =>
    fs
      .readFileSync(filePath, "utf-8")
      .split("\n")
      .flatMap((line, i) =>
        [
          ...line.matchAll(DOT_ACCESS_PATTERN),
          ...line.matchAll(BRACKET_ACCESS_PATTERN),
        ]
          .map((m) => ({
            name: m[1],
            file: path.relative(srcDir, filePath),
            line: i + 1,
          }))
          .filter(
            (ref) =>
              !registeredNames.has(ref.name) &&
              !IGNORED_PROPERTIES.has(ref.name),
          ),
      ),
  );

/**
 * Configure build-time collection validation.
 *
 * Runs static analysis before the build starts to catch references to
 * unregistered collections. Template typos like `collections.produts`
 * will fail the build immediately.
 *
 * @param {import("#lib/types").UserConfig} eleventyConfig
 */
export const configureCollectionValidation = (
  eleventyConfig,
  srcDir = SRC_DIR,
) => {
  eleventyConfig.on("eleventy.before", () => {
    const registeredNames = buildRegisteredNames(srcDir);
    const violations = findViolations(srcDir, registeredNames);

    if (violations.length > 0) {
      const details = violations
        .map((v) => `  - ${v.file}:${v.line} → collections.${v.name}`)
        .join("\n");
      throw new Error(
        "Unregistered collection references found:\n" +
          `${details}\n\nRegister via addCollection() or fix the typo.`,
      );
    }
  });
};
