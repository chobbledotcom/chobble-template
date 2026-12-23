import fs from "node:fs";
import path from "node:path";
import { parseFrontMatter } from "@chobble/engine/front-matter";
import {
  getIncludedCollectionNames,
  normalizePageTags,
  validPageTags,
} from "#engine/Data/CollectionNames.js";
import { mergeData } from "#engine/Data/Merge.js";
import { findLayout, isTemplate, layoutKey } from "#engine/TemplateFileSlug.js";
import { discoverProjectFiles } from "#engine/Util/FileDiscovery.js";
import { normalizeSeparators } from "#engine/Util/PathNormalizer.js";
import { SRC_DIR } from "#lib/paths.js";
import { frozenSet } from "#utils/fp/set.js";

// Liquid exposes size and length on the collection object itself.
const IGNORED_PROPERTIES = frozenSet(["size", "length"]);

/** Match literal names without executing directory modules. */
const ADD_COLLECTION_PATTERN = /\.addCollection\(\s*["']([^"']+)["']/g;
const TAG_ARRAY_PATTERN = /(?:["']tags["']|\btags)\s*:\s*\[([^\]]*)\]/g;
const TAG_STRING_PATTERN = /(?:["']tags["']|\btags)\s*:\s*["']([^"']+)["']/g;
const TAG_ELEMENT_PATTERN = /["']([^"']+)["']/g;
const LITERAL = /(?:["']([^"']*)["']|\[([^\]]*)\]|(true|false|null))/;
const DEFAULT_EXPORT_PATTERN = new RegExp(
  `export\\s+default\\s+${LITERAL.source}\\s*;?\\s*$`,
);
const LOCAL_FIELD_PATTERN = new RegExp(
  /(?:^|[,{])\s*["']?((?:override:)?(?:layout|tags|eleventyExcludeFromCollections))["']?\s*:\s*/
    .source +
    LITERAL.source +
    /(?=\s*[,}])/.source,
  "g",
);

/** Match collections.NAME (dot notation) in templates */
const DOT_ACCESS_PATTERN = /collections\.([a-zA-Z_][\w-]*)/g;

/** Bracket notation requires matching quotes. */
const BRACKET_ACCESS_PATTERN = /collections\[(["'])([^\r\n]+?)\1\]/g;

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

/** Read literal module fields without executing project code.
 * @param {string} text @param {string} list @param {string} scalar */
const literalField = (text, list, scalar) => {
  if (list !== undefined) return captures(list, TAG_ELEMENT_PATTERN);
  return scalar ? JSON.parse(scalar) : text;
};

/** @param {string} source @param {string} file */
export const literalCollectionFields = (source, file) =>
  Object.fromEntries(
    Array.from(
      source.matchAll(LOCAL_FIELD_PATTERN),
      ([, key, text, list, scalar]) => {
        const value = literalField(text, list, scalar);
        return [key, key === "tags" ? normalizePageTags(value, file) : value];
      },
    ),
  );

/** Each directory's own file overrides its configured defaults.
 * @param {Record<string, Header>} layers @param {Record<string, Header>} defaults
 * @param {string} root @param {string} dir @returns {Header} */
const directoryFields = (layers, defaults, root, dir) => {
  if (!dir) return mergeData({}, defaults?.["."], layers[root]);
  const { dir: parent, base } = path.posix.parse(dir);
  return mergeData(
    directoryFields(layers, defaults, root, parent),
    defaults?.[dir],
    layers[`${dir}/${base}`],
  );
};

/** @param {Record<string, Header | undefined>} layouts @param {unknown} key
 * @param {string} layoutPrefix @param {Header[]} [parents] @returns {Header[]} */
const layoutChain = (layouts, key, layoutPrefix, parents = []) => {
  if (typeof key !== "string" || !key) return parents;
  const name = findLayout(path.posix.join(layoutPrefix, key), (file) =>
    Object.hasOwn(layouts, file),
  );
  const header = name && layouts[name];
  if (!header || parents.includes(header)) return parents;
  return layoutChain(layouts, header.layout, layoutPrefix, [
    header,
    ...parents,
  ]);
};

/** @param {Record<string, string>} modules @param {"json" | "js"} extension */
const globalFields = (modules, extension) => {
  /** Read literal exports without running project code. @param {string} source */
  const parse = (source) => {
    const literal = source.match(DEFAULT_EXPORT_PATTERN);
    if (!literal) return;
    return literalField(literal[1], literal[2], literal[3]);
  };
  return Object.fromEntries(
    ["layout", "tags", "eleventyExcludeFromCollections"].flatMap((key) => {
      const source = modules[`_data/${key}.${extension}`];
      if (source === undefined) return [];
      const value = extension === "json" ? JSON.parse(source) : parse(source);
      return value === undefined ? [] : [[key, value]];
    }),
  );
};

/** Only active layouts publish tags. Merge parents first so the page's
 * own overrides and exclusions have the same precedence as in the engine.
 * @param {string} srcDir
 * @param {{ projectRoot?: string, directories?: Record<string, string | undefined>, resolvedDirs?: boolean, passthroughCopies?: Record<string, unknown> }} [options] */
export const collectionSources = async (srcDir, options = {}) => {
  const inputDir = path.resolve(srcDir);
  const parent = path.dirname(inputDir);
  const projectRoot = options.projectRoot
    ? path.resolve(options.projectRoot)
    : path.basename(inputDir) === "src" ||
        fs.existsSync(path.join(parent, ".eleventy.js"))
      ? parent
      : inputDir;
  const discovered = await discoverProjectFiles({
    ...options,
    projectRoot,
    inputDir,
  });
  const [headers, pages] = await Promise.all([
    readHeaders(inputDir, discovered.layoutFiles),
    readHeaders(inputDir, discovered.sources),
  ]);
  const layouts = Object.fromEntries(
    discovered.layoutFiles.map((name, i) => [name, headers[i]]),
  );
  const modules = Object.fromEntries(
    discovered.modules.map((file) => [
      file,
      fs.readFileSync(path.join(inputDir, file), "utf8"),
    ]),
  );
  const configFile = path.join(projectRoot, ".eleventy.js");
  return {
    ...discovered,
    inputDir,
    templates: Array.from(
      new Set([
        ...discovered.sources,
        ...discovered.layoutFiles,
        ...discovered.includeFiles.filter(isTemplate),
      ]),
    ),
    layouts,
    pages,
    modules,
    root: path.basename(inputDir),
    config: fs.existsSync(configFile)
      ? fs.readFileSync(configFile, "utf8")
      : "",
  };
};

/** @param {string} source @param {RegExp} pattern */
const captures = (source, pattern) =>
  Array.from(source.matchAll(pattern), (match) => match[match.length - 1]);

/** @param {string} srcDir */
export const collectionConfigPath = (srcDir) =>
  path.join(path.dirname(srcDir), ".eleventy.js");

/** @param {Awaited<ReturnType<typeof collectionSources>>} index
 * @param {{ directoryData: Record<string, Header>, globalData: Header }} defaults */
export const describeCollections = (index, defaults) => {
  const global = mergeData(
    globalFields(index.modules, "json"),
    globalFields(index.modules, "js"),
    defaults.globalData,
  );
  const customNames = frozenSet([
    ...captures(index.config, ADD_COLLECTION_PATTERN),
    ...Object.entries(index.modules).flatMap(([file, source]) =>
      file.endsWith(".js") ? captures(source, ADD_COLLECTION_PATTERN) : [],
    ),
  ]);
  const moduleTags = Object.values(index.modules).flatMap((source) => [
    ...captures(source, TAG_STRING_PATTERN).flatMap((tags) => tags.split(",")),
    ...captures(source, TAG_ARRAY_PATTERN).flatMap((list) =>
      captures(list, TAG_ELEMENT_PATTERN),
    ),
  ]);
  const suffix = ".11tydata.js";
  const layers = Object.fromEntries(
    Object.entries(index.modules)
      .filter(([file]) => file.endsWith(suffix))
      .map(([file, source]) => [
        file.slice(0, -suffix.length),
        literalCollectionFields(source, file),
      ]),
  );
  const pageTags = index.pages.flatMap((page = {}, i) => {
    const { dir, name } = path.posix.parse(index.sources[i]);
    const local = directoryFields(
      layers,
      defaults.directoryData,
      index.root,
      dir,
    );
    if (name !== (dir ? path.posix.basename(dir) : index.root))
      mergeData(local, layers[path.posix.join(dir, name)]);
    const layout = layoutKey(page, local, global);
    const data = mergeData(
      {},
      global,
      ...layoutChain(index.layouts, layout, index.layoutPrefix),
      local,
      page,
    );
    return Array.from(getIncludedCollectionNames(data));
  });
  const tagNames = frozenSet(["all", ...moduleTags, ...pageTags]);
  return {
    all: frozenSet([...tagNames, ...customNames]),
    tagNames,
    customNames,
  };
};

/** @param {Awaited<ReturnType<typeof collectionSources>>} index
 * @param {{ directoryData: Record<string, Header>, globalData: Header }} defaults */
export const buildRegisteredNames = (index, defaults) =>
  describeCollections(index, defaults).all;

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
    const rawInput = eleventyConfig.directories?.input;
    const relativeEngineDirs = Boolean(rawInput && !path.isAbsolute(rawInput));
    const inputDir = rawInput ? path.resolve(rawInput) : srcDir;
    const index = await collectionSources(inputDir, {
      projectRoot: relativeEngineDirs ? process.cwd() : undefined,
      directories: eleventyConfig.directories,
      resolvedDirs: relativeEngineDirs,
      passthroughCopies: eleventyConfig.passthroughCopies,
    });
    const registeredNames = buildRegisteredNames(index, eleventyConfig);
    const files = index.templates.filter((name) =>
      TEMPLATE_EXTENSIONS.has(path.extname(name)),
    );
    const displayBase = path.resolve(srcDir);
    const violations = files.flatMap((file) => {
      const fullPath = path.join(index.inputDir, file);
      const displayPath = normalizeSeparators(
        path.relative(displayBase, fullPath),
      );
      return fs
        .readFileSync(fullPath, "utf-8")
        .split("\n")
        .flatMap((line, i) =>
          [
            ...captures(line, DOT_ACCESS_PATTERN),
            ...captures(line, BRACKET_ACCESS_PATTERN),
          ].flatMap((name) =>
            registeredNames.has(name) || IGNORED_PROPERTIES.has(name)
              ? []
              : [`  - ${displayPath}:${i + 1} → collections.${name}`],
          ),
        );
    });

    if (violations.length > 0) {
      throw new Error(
        "Unregistered collection references found:\n" +
          `${violations.join("\n")}\n\nRegister via addCollection() or fix the typo.`,
      );
    }
  });
};
