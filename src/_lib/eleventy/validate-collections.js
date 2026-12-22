/**
 * Build-time validation of collection references.
 *
 * Ensures every `collections.foo` or `collections["foo"]` referenced in
 * templates corresponds to a registered Eleventy collection. Catches typos
 * and references to non-existent collections that would silently return
 * undefined at build time.
 *
 * Uses static analysis to discover both registered collection names
 * (from addCollection calls, directory data and front matter) and template
 * references (from .html and .liquid files). Runs before the build
 * starts so errors are caught early.
 */
import fs from "node:fs";
import path from "node:path";
import { parseFrontMatter } from "@chobble/engine/front-matter";
import { globSync } from "tinyglobby";
import {
  getIncludedCollectionNames,
  normalizePageTags,
  validPageTags,
} from "#engine/Data/CollectionNames.js";
import { mergeData } from "#engine/Data/Merge.js";
import { findLayout, isTemplate } from "#engine/TemplateFileSlug.js";
import { SRC_DIR } from "#lib/paths.js";
import { frozenSet } from "#utils/fp/set.js";

const ADD_COLLECTION = /\.addCollection\(\s*"([^"]+)"/g;
const TAG_ARRAY = /"?tags"?\s*:\s*\[\s*"([^"]+)"\s*\]/g;
const TAG_STRING = /"?tags"?\s*:\s*"([^"]+)"/g;
const DOT_ACCESS = /collections\.([a-zA-Z_][\w-]*)/g;
const BRACKET_ACCESS = /collections\[(["'])([^\r\n]+?)\1\]/g;

/** Match literal names without executing directory modules. */
const ADD_COLLECTION_PATTERN = /\.addCollection\(\s*["']([^"']+)["']/g;
const TAG_ARRAY_PATTERN = /(?:["']tags["']|\btags)\s*:\s*\[([^\]]*)\]/g;
const TAG_STRING_PATTERN = /(?:["']tags["']|\btags)\s*:\s*["']([^"']+)["']/g;
const TAG_ELEMENT_PATTERN = /["']([^"']+)["']/g;
const DEFAULT_EXPORT_PATTERN =
  /export\s+default\s+(?:["']([^"']*)["']|\[([^\]]*)\]|(true|false|null))\s*;?\s*$/;

/** Match collections.NAME (dot notation) in templates */
const DOT_ACCESS_PATTERN = /collections\.([a-zA-Z_][\w-]*)/g;

/** Bracket notation requires matching quotes. */
const BRACKET_ACCESS_PATTERN = /collections\[(["'])([^"']+)\1\]/g;

const TEMPLATE_EXTENSIONS = frozenSet([".html", ".liquid"]);

/** @param {string} dir @param {string[]} paths */
const readHeaders = (dir, paths) =>
  Promise.all(
    paths.map(async (file) => {
      // Like the module scan, close each file before opening the next one.
      const source = fs.readFileSync(path.join(dir, file), "utf8");
      if (!/tags|layout|eleventyExcludeFromCollections/.test(source)) return;
      // The engine and mapper diagnose malformed headers at the source file.
      // A bad page must not prevent independent templates from being checked.
      const data = await (async () => parseFrontMatter(source).data)().catch(
        () => undefined,
      );
      if (
        !data ||
        !validPageTags(data.tags) ||
        !validPageTags(data["override:tags"])
      )
        return;
      if ("tags" in data) data.tags = normalizePageTags(data.tags, file);
      return data;
    }),
  );

/** @typedef {Record<string, unknown>} Header */

/** Static .11tydata.js values only: never execute project code in the mapper.
 * Check the page sidecar first, then the nearest directory and its parents.
 * @param {Awaited<ReturnType<typeof collectionSources>>} data @param {string} stem
 * @param {string} [dir] @returns {unknown} */
const inheritedLayout = (data, stem, dir = path.posix.dirname(stem)) => {
  const layout = data.modules[`${stem}.11tydata.js`]?.match(
    /\blayout\b["']?\s*:\s*(?:["']([^"']*)["']|false|null)/,
  );
  if (layout) return layout[1];
  if (!dir) return data.global.layout;
  if (dir === ".") return inheritedLayout(data, data.root, "");
  const next = path.posix.join(dir, path.posix.basename(dir));
  return inheritedLayout(data, next, path.posix.dirname(dir));
};

/** @param {Record<string, Header | undefined>} layouts @param {unknown} key
 * @param {Header[]} [parents] @returns {Header[]} */
const layoutChain = (layouts, key, parents = []) => {
  if (typeof key !== "string" || !key) return parents;
  const name = findLayout(path.posix.join("_layouts", key), (file) =>
    Object.hasOwn(layouts, file),
  );
  const header = name && layouts[name];
  if (!header || parents.includes(header)) return parents;
  return layoutChain(layouts, header.layout, [header, ...parents]);
};

/** @param {Record<string, string>} modules @param {"json" | "js"} extension */
const globalFields = (modules, extension) => {
  /** Read literal exports without running project code. @param {string} source */
  const literalExport = (source) => {
    const literal = source.match(DEFAULT_EXPORT_PATTERN);
    if (!literal) return;
    const [, text, list, scalar] = literal;
    if (list !== undefined) return captures(list, TAG_ELEMENT_PATTERN);
    return scalar ? JSON.parse(scalar) : text;
  };
  const parse = extension === "json" ? JSON.parse : literalExport;
  return Object.fromEntries(
    ["layout", "tags", "eleventyExcludeFromCollections"].flatMap((key) => {
      const source = modules[`_data/${key}.${extension}`];
      if (source === undefined) return [];
      const value = parse(source);
      return value === undefined ? [] : [[key, value]];
    }),
  );
};

/** Only active layouts publish tags. Merge parents first so the page's
 * own overrides and exclusions have the same precedence as in the engine.
 * @param {string} srcDir */
export const collectionSources = async (srcDir) => {
  const files = globSync("**", { cwd: srcDir, onlyFiles: true }).sort();
  const templates = files.filter(isTemplate);
  const sources = templates.filter(
    (name) => !/^(?:_data|_includes|_layouts|assets|files|images)\//.test(name),
  );
  const names = templates.filter((file) => file.startsWith("_layouts/"));
  const headers = await readHeaders(srcDir, names);
  const pages = await readHeaders(srcDir, sources);
  const layouts = Object.fromEntries(
    names.map((name, i) => [name, headers[i]]),
  );
  const modules = Object.fromEntries(
    files
      .filter((name) => /\.js(?:on)?$/.test(name))
      .map((file) => [file, fs.readFileSync(path.join(srcDir, file), "utf8")]),
  );
  const root = path.basename(srcDir);
  const global = mergeData(
    globalFields(modules, "json"),
    globalFields(modules, "js"),
  );
  return { files, templates, sources, layouts, pages, modules, global, root };
};

/** @param {string} source @param {RegExp} pattern */
const captures = (source, pattern) =>
  Array.from(source.matchAll(pattern), (match) => match[match.length - 1]);

/** @param {string} srcDir */
export const collectionConfigPath = (srcDir) =>
  path.join(path.dirname(srcDir), ".eleventy.js");

/** @param {string} srcDir @param {Awaited<ReturnType<typeof collectionSources>>} index */
export const buildRegisteredNames = (srcDir, index) => {
  const config = collectionConfigPath(srcDir);
  const registrations = fs.existsSync(config)
    ? captures(fs.readFileSync(config, "utf-8"), ADD_COLLECTION_PATTERN)
    : [];
  const names = Object.entries(index.modules).flatMap(([file, source]) => [
    ...(file.endsWith(".js") ? captures(source, ADD_COLLECTION_PATTERN) : []),
    ...captures(source, TAG_STRING_PATTERN).flatMap((tags) => tags.split(",")),
    ...captures(source, TAG_ARRAY_PATTERN).flatMap((list) =>
      captures(list, TAG_ELEMENT_PATTERN),
    ),
  ]);
  const tags = index.pages.flatMap((page = {}, i) => {
    const key = Object.hasOwn(page, "override:layout")
      ? "override:layout"
      : "layout";
    const layout = Object.hasOwn(page, key)
      ? page[key]
      : inheritedLayout(index, index.sources[i].replace(/\.[^.]+$/, ""));
    const data = mergeData(
      {},
      index.global,
      ...layoutChain(index.layouts, layout),
      page,
    );
    return Array.from(getIncludedCollectionNames(data));
  });
  return frozenSet(["all", ...registrations, ...names, ...tags]);
};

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
  eleventyConfig.on("eleventy.before", async () => {
    const index = await collectionSources(srcDir);
    const registeredNames = buildRegisteredNames(srcDir, index);
    const files = index.templates.filter((name) =>
      TEMPLATE_EXTENSIONS.has(path.extname(name)),
    );
    const violations = files.flatMap((file) =>
      fs
        .readFileSync(path.join(srcDir, file), "utf-8")
        .split("\n")
        .flatMap((line, i) =>
          [
            ...captures(line, DOT_ACCESS_PATTERN),
            ...captures(line, BRACKET_ACCESS_PATTERN),
          ].flatMap((name) =>
            registeredNames.has(name) || IGNORED_PROPERTIES.has(name)
              ? []
              : [`  - ${file}:${i + 1} → collections.${name}`],
          ),
        ),
    );

    if (violations.length > 0) {
      const details = violations.join("\n");
      throw new Error(
        "Unregistered collection references found:\n" +
          `${violations.join("\n")}\n\nRegister via addCollection() or fix the typo.`,
      );
    }
  });
};
