import { existsSync, readFileSync } from "node:fs";
import { posix } from "node:path";
import { parseSync, Visitor } from "oxc-parser";
import {
  collectionConfigPath,
  collectionSources,
  describeCollections,
  literalCollectionFields,
} from "#eleventy/validate-collections.js";
import { templateFileInfo } from "#engine/TemplateFileSlug.js";
import { join } from "#lib/paths.js";

/** @typedef {import("#scripts/lib/liquid-parts.js").Targets} Targets */

/** @param {Iterable<string>} names */
const alternatives = (names) =>
  Array.from(new Set(names), (name) => JSON.stringify(name)).join(" | ") ||
  "never";

/** @param {string[]} files @param {string} directory */
const beneath = (files, directory) =>
  files
    .filter((file) => file.startsWith(directory))
    .map((file) => file.slice(directory.length));

/** @param {string} file */
const withStem = (file) => [file, file.slice(0, -posix.extname(file).length)];

/** @param {string} name */
const filePaths = (name) => [name, `./${name}`, `/${name}`];

/** @param {string[]} pages @param {string[]} sources */
const itemPaths = (pages, sources) => {
  const names = new Set(pages);
  for (const page of sources) {
    let dir = posix.dirname(page);
    while (dir !== "." && !names.has(dir)) {
      names.add(dir);
      names.add(`${dir}/`);
      dir = posix.dirname(dir);
    }
  }
  return Array.from(names).flatMap((name) => [
    ...filePaths(name),
    ...rooted(`src/${name}`),
  ]);
};

/** @param {string[]} pages */
const snippetNames = (pages) =>
  beneath(pages, "snippets/").flatMap((file) => [
    ...withStem(posix.basename(file)),
    `src/snippets/${file}`,
    `snippets/${file}`,
  ]);

/** @param {string[]} files */
const imageTargets = (files) => {
  const images = files.filter((name) =>
    /\.(?:avif|gif|ico|jpe?g|png|svg|tiff?|webp)$/i.test(name),
  );
  const paths = images.flatMap((name) => [`/${name}`, `src/${name}`]);
  const remote = ["https://", "http://", "//", "data:"]
    .map((prefix) => ` | \`${prefix}\${string}\``)
    .join("");
  const relative = beneath(images, "images/");
  return {
    Image:
      alternatives([
        ...paths,
        ...relative,
        ...relative.map((name) => `images/${name}`),
      ]) + remote,
    Thumbnail:
      alternatives([
        ...paths,
        ...images,
        ...images.map((name) => `/src/${name}`),
      ]) + remote,
  };
};

/** @param {string} file */
const liquidNames = (file) => {
  if (!file.endsWith(".liquid")) return [file];
  const names = withStem(file);
  return posix.extname(names[1]) ? [file] : names;
};

/** @param {string} name */
const rooted = (name) => [name, `./${name}`];

/** Only the include block has a fixed caller. renderFile has none, and
 * processLiquidStrings uses just _includes with no default extension.
 * @param {string[]} files @param {string} includesPrefix */
const includeTargets = (files, includesPrefix) => {
  const includes = beneath(files, includesPrefix);
  const paths = files.flatMap(liquidNames);
  const roots = alternatives([
    ...includes.flatMap(liquidNames).flatMap(rooted),
    ...paths.flatMap(rooted),
    ...paths.map((name) => `../${name}`),
  ]);
  const local = paths.map((name) => {
    const path = posix.relative(`${includesPrefix}design-system/blocks`, name);
    return path.startsWith("../") ? path : `./${path}`;
  });
  return {
    paths: new Set(paths),
    embedded: alternatives(includes.flatMap(rooted)),
    RenderFile: roots,
    Include: `${roots} | ${alternatives(local)}`,
  };
};

/** @param {Awaited<ReturnType<typeof collectionSources>>} index
 * @returns {Omit<Targets, "Collection" | "tagCollections" | "customCollections">} */
const pathTargets = ({
  files,
  sources,
  layoutFiles,
  includesPrefix,
  layoutPrefix,
  inputPrefix,
  excluded,
}) => {
  const pages = sources.filter((name) => name.endsWith(".md"));
  return {
    ...imageTargets(files),
    ...includeTargets(files, includesPrefix),
    inputPrefix,
    excluded,
    Download: alternatives(files.flatMap(filePaths)),
    Snippet: alternatives(snippetNames(pages)),
    Category: alternatives(
      sources
        .filter((name) => name.startsWith("guide-categories/"))
        .map((name) => templateFileInfo(name, "").fileSlug),
    ),
    Item: alternatives(itemPaths(pages, sources)),
    Layout: alternatives(beneath(layoutFiles, layoutPrefix).flatMap(withStem)),
  };
};

/** @param {import("oxc-parser").PropertyKey} key */
const literalName = (key) => {
  if (key.type === "Identifier") return key.name;
  if (key.type === "Literal") return String(key.value);
};

/** @param {import("oxc-parser").ObjectExpression} object @param {string} source */
const directoryMap = (object, source) =>
  Object.fromEntries(
    object.properties.flatMap((entry) => {
      if (
        entry.type !== "Property" ||
        entry.computed ||
        entry.value.type !== "ObjectExpression"
      )
        return [];
      const { key, value } = entry;
      const dir = literalName(key);
      if (dir === undefined) return [];
      const fields = source.slice(value.start, value.end);
      return [[dir, literalCollectionFields(fields, dir)]];
    }),
  );

/** @param {import("oxc-parser").AssignmentExpression["left"]} left */
const cascadeField = (left) => {
  if (
    left.type !== "MemberExpression" ||
    left.computed ||
    left.property.type !== "Identifier"
  )
    return;
  const { name } = left.property;
  if (name === "directoryData" || name === "globalData") return name;
};

/** Read literal cascade defaults without importing or running a site's config.
 * @param {Awaited<ReturnType<typeof collectionSources>>} index */
const configuredFields = ({ config, modules }) => {
  const imports = new Map();
  const defaults = { directoryData: {}, globalData: {} };
  /** @param {keyof typeof defaults} field @param {import("oxc-parser").ObjectExpression} node @param {string} source */
  const recordDefaults = (field, node, source) => {
    defaults[field] =
      field === "directoryData"
        ? directoryMap(node, source)
        : literalCollectionFields(
            source.slice(node.start, node.end),
            "globalData",
          );
  };
  /** @param {keyof typeof defaults} field @param {string} name */
  const readBinding = (field, name) => {
    const binding = imports.get(name);
    const source = binding ? binding.source : config;
    const exported = binding ? binding.exported : name;
    if (!source) return;
    new Visitor({
      VariableDeclarator({ id, init }) {
        if (
          id.type === "Identifier" &&
          id.name === exported &&
          init?.type === "ObjectExpression"
        )
          recordDefaults(field, init, source);
      },
    }).visit(parseSync("config-data.js", source).program);
  };
  new Visitor({
    ImportDeclaration({ source, specifiers }) {
      const file = source.value
        .replace(/^#collections\//, "_lib/collections/")
        .replace(/^\.\/src\//, "");
      for (const binding of specifiers) {
        if (binding.type !== "ImportSpecifier") continue;
        imports.set(binding.local.name, {
          source: modules[file],
          exported: literalName(binding.imported),
        });
      }
    },
    AssignmentExpression({ left, right }) {
      const field = cascadeField(left);
      if (!field) return;
      if (right.type === "ObjectExpression")
        recordDefaults(field, right, config);
      if (right.type === "Identifier") readBinding(field, right.name);
    },
  }).visit(parseSync(".eleventy.js", config).program);
  return defaults;
};

/** @param {import("oxc-parser").ObjectPropertyKind} entry */
const literalEntry = (entry) => {
  if (entry.type !== "Property" || entry.computed) return [];
  const key = literalName(entry.key);
  if (key === undefined) return [];
  const { value } = entry;
  return [
    [
      key,
      value.type === "Literal" && typeof value.value === "string"
        ? value.value
        : true,
    ],
  ];
};

/** @param {import("oxc-parser").ObjectExpression} object */
const stringMap = (object) =>
  Object.fromEntries(object.properties.flatMap(literalEntry));

/** @param {import("oxc-parser").ObjectExpression} object */
const dirEntries = (object) =>
  Object.fromEntries(
    Object.entries(stringMap(object)).filter(
      ([, value]) => typeof value === "string",
    ),
  );

/** @param {import("oxc-parser").Expression | null | undefined} node */
const returnedDir = (node) => {
  if (node?.type !== "ObjectExpression") return;
  const dirProp = node.properties.find(
    (entry) =>
      entry.type === "Property" &&
      !entry.computed &&
      literalName(entry.key) === "dir" &&
      entry.value.type === "ObjectExpression",
  );
  return dirProp?.type === "Property" &&
    dirProp.value.type === "ObjectExpression"
    ? dirEntries(dirProp.value)
    : undefined;
};

/** @param {string} src */
const discoveryConfig = (src) => {
  const file = collectionConfigPath(src);
  if (!existsSync(file))
    return {
      directories: {},
      passthroughCopies: {
        "src/assets": true,
        "src/files": true,
        "src/images": true,
      },
    };
  const result = { directories: {}, passthroughCopies: {} };
  new Visitor({
    AssignmentExpression({ left, right }) {
      if (
        left.type === "MemberExpression" &&
        !left.computed &&
        left.property.type === "Identifier" &&
        left.property.name === "passthroughCopies" &&
        right.type === "ObjectExpression"
      )
        result.passthroughCopies = stringMap(right);
    },
    ReturnStatement({ argument }) {
      const dirs = returnedDir(argument);
      if (dirs) result.directories = dirs;
    },
  }).visit(parseSync(".eleventy.js", readFileSync(file, "utf8")).program);
  return result;
};

/** Keep site files out of the module cache: a new project after a rename
 * must have a different config identity, even for unchanged referring pages.
 * @param {string} src */
export const siteTargets = async (src) => {
  const index = await collectionSources(src, discoveryConfig(src));
  const collections = existsSync(src)
    ? describeCollections(index, configuredFields(index))
    : { all: [], tagNames: ["all"], customNames: [] };
  const targets = {
    ...pathTargets(index),
    Collection: alternatives(collections.all),
    tagCollections: alternatives(collections.tagNames),
    customCollections: alternatives(collections.customNames),
  };
  return {
    targets,
    watchedFiles: [
      collectionConfigPath(src),
      ...index.ignoreFiles,
      ...index.files.map((file) => join(src, file)),
    ],
  };
};
