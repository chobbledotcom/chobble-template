import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { posix } from "node:path";
import { parseFrontMatter } from "@chobble/engine/front-matter";
import { globSync } from "tinyglobby";
import {
  buildRegisteredNames,
  collectionConfigPath,
} from "#eleventy/validate-collections.js";
import {
  getIncludedCollectionNames,
  normalizePageTags,
  validPageTags,
} from "#engine/Data/CollectionNames.js";
import { mergeData } from "#engine/Data/Merge.js";
import {
  findLayout,
  isTemplate,
  templateFileInfo,
} from "#engine/TemplateFileSlug.js";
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
    name,
    `./${name}`,
    `/${name}`,
    `src/${name}`,
    `./src/${name}`,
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
 * @param {string[]} files */
const includeTargets = (files) => {
  const includes = beneath(files, "_includes/");
  const paths = files.flatMap(liquidNames);
  const roots = alternatives([
    ...includes.flatMap(liquidNames).flatMap(rooted),
    ...paths.flatMap(rooted),
    ...paths.map((name) => `../${name}`),
  ]);
  const local = paths.map((name) => {
    const path = posix.relative("_includes/design-system/blocks", name);
    return path.startsWith("../") ? path : `./${path}`;
  });
  return {
    paths: new Set(paths),
    embedded: alternatives(includes.flatMap(rooted)),
    RenderFile: roots,
    Include: `${roots} | ${alternatives(local)}`,
  };
};

/** @param {string[]} files @param {string[]} sources @param {string[]} templates @returns {Omit<Targets, "Collection">} */
const pathTargets = (files, sources, templates) => {
  const pages = sources.filter((name) => name.endsWith(".md"));
  return {
    ...imageTargets(files),
    ...includeTargets(files),
    Download: alternatives(files.flatMap((name) => [name, `/${name}`])),
    Snippet: alternatives(snippetNames(pages)),
    Category: alternatives(
      sources
        .filter((name) => name.startsWith("guide-categories/"))
        .map((name) => templateFileInfo(name, "").fileSlug),
    ),
    Item: alternatives(itemPaths(pages, sources)),
    Layout: alternatives(beneath(templates, "_layouts/").flatMap(withStem)),
  };
};

/** @param {string} file */
const collectionHeader = async (file) => {
  const source = await readFile(file, "utf8");
  if (!/tags|layout|eleventyExcludeFromCollections/.test(source)) return;
  // The file transform diagnoses malformed headers and invalid tag values.
  // Neither should prevent unrelated files from opening, even if this page
  // is outside the tsconfig. Read errors still propagate.
  const parseHeader = async () => parseFrontMatter(source);
  const page = await parseHeader().catch(() => undefined);
  if (!page || !validPageTags(page.data.tags)) return;
  const { data } = page;
  if ("tags" in data) data.tags = normalizePageTags(data.tags, file);
  return data;
};

/** @typedef {(key: unknown) => Record<string, unknown> | undefined} LayoutLookup */

/** @param {string} src @param {string[]} templates @returns {Promise<LayoutLookup>} */
const layoutHeaders = async (src, templates) => {
  const names = beneath(templates, "_layouts/");
  const headers = await Promise.all(
    names.map((name) => collectionHeader(join(src, "_layouts", name))),
  );
  const layouts = new Map(names.map((name, i) => [name, headers[i]]));
  return (key) => {
    if (typeof key !== "string" || !key) return;
    const name = findLayout(posix.normalize(key), (path) => layouts.has(path));
    if (name) return layouts.get(name);
  };
};

/** Only used layouts publish tags. Follow parent layouts before applying
 * the page's own overrides and exclusions, as in Template.getData.
 * @param {Record<string, unknown> | undefined} page
 * @param {LayoutLookup} lookup */
const pageCollections = (page, lookup) => {
  if (!page) return [];
  const key = Object.hasOwn(page, "override:layout")
    ? page["override:layout"]
    : page.layout;
  const parents = new Set();
  let layout = lookup(key);
  while (layout && !parents.has(layout)) {
    parents.add(layout);
    layout = lookup(layout.layout);
  }
  const data = parents.size
    ? mergeData({}, ...Array.from(parents).reverse(), page)
    : mergeData({}, page);
  if (!validPageTags(data.tags)) return [];
  return Array.from(getIncludedCollectionNames(data));
};

/** Keep site files out of the module cache: a new project after a rename
 * must have a different config identity, even for unchanged referring pages.
 * @param {string} src */
export const siteTargets = async (src) => {
  const files = globSync("**/*", { cwd: src, onlyFiles: true }).sort();
  const templates = files.filter(isTemplate);
  const sources = templates.filter(
    (name) => !/^(?:_|assets\/|files\/|images\/)/.test(name),
  );
  const [layouts, pages] = await Promise.all([
    layoutHeaders(src, templates),
    Promise.all(sources.map((name) => collectionHeader(join(src, name)))),
  ]);
  const collections = existsSync(src) ? buildRegisteredNames(src) : [];
  const targets = {
    ...pathTargets(files, sources, templates),
    Collection: alternatives([
      ...collections,
      ...pages.flatMap((page) => pageCollections(page, layouts)),
    ]),
  };
  return {
    targets,
    watchedFiles: [
      collectionConfigPath(src),
      ...files.map((file) => join(src, file)),
    ],
  };
};
