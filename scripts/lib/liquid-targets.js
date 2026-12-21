import { existsSync } from "node:fs";
import { posix } from "node:path";
import {
  buildRegisteredNames,
  collectionConfigPath,
  collectionSources,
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

/** Keep site files out of the module cache: a new project after a rename
 * must have a different config identity, even for unchanged referring pages.
 * @param {string} src */
export const siteTargets = async (src) => {
  const index = await collectionSources(src);
  const { files, sources, templates } = index;
  const collections = existsSync(src) ? buildRegisteredNames(src, index) : [];
  const targets = {
    ...pathTargets(files, sources, templates),
    Collection: alternatives(collections),
  };
  return {
    targets,
    watchedFiles: [
      collectionConfigPath(src),
      ...files.map((file) => join(src, file)),
    ],
  };
};
