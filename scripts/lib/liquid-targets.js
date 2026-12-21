import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { posix } from "node:path";
import { parseFrontMatter } from "@chobble/engine/front-matter";
import { globSync } from "tinyglobby";
import { buildRegisteredNames } from "#eleventy/validate-collections.js";
import { getIncludedCollectionNames } from "#engine/Data/CollectionNames.js";
import { mergeData } from "#engine/Data/Merge.js";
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

/** @param {string[]} pages */
const itemPaths = (pages) => {
  const names = new Set(pages);
  for (const page of pages) {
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

/** @param {string[]} pages @param {string} directory */
const contentNames = (pages, directory) =>
  beneath(pages, directory).flatMap((file) => [
    ...withStem(posix.basename(file)),
    `src/${directory}${file}`,
    `${directory}${file}`,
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
const liquidNames = (file) =>
  file.endsWith(".liquid") ? withStem(file) : [file];

/** @param {string[]} files @param {string[]} pages @param {string[]} templates @returns {Omit<Targets, "Collection">} */
const pathTargets = (files, pages, templates) => {
  const includes = beneath(templates, "_includes/").flatMap(liquidNames);
  return {
    ...imageTargets(files),
    Download: alternatives(files.flatMap((name) => [name, `/${name}`])),
    Include: alternatives(includes),
    RenderFile: alternatives([...includes, ...templates.flatMap(liquidNames)]),
    Snippet: alternatives(contentNames(pages, "snippets/")),
    Category: alternatives(contentNames(pages, "guide-categories/")),
    Item: alternatives(itemPaths(pages)),
    Layout: alternatives(beneath(templates, "_layouts/").flatMap(withStem)),
  };
};

/** @param {string} file */
const pageCollections = async (file) => {
  const source = await readFile(file, "utf8");
  if (!source.includes("tags")) return [];
  // A partial header in the editor is diagnosed by the file transform.
  // Only recover from a header parse error, not a failed read.
  const parseHeader = async () => parseFrontMatter(source);
  const page = await parseHeader().catch(() => undefined);
  return page
    ? Array.from(getIncludedCollectionNames(mergeData({}, page.data)))
    : [];
};

/** Keep site files out of the module cache: a new project after a rename
 * must have a different config identity, even for unchanged referring pages.
 * @param {string} src */
export const siteTargets = async (src) => {
  const files = globSync("**/*", { cwd: src, onlyFiles: true }).sort();
  const templates = files.filter((name) => /\.(?:html|liquid|md)$/.test(name));
  const sources = templates.filter(
    (name) => !/^(?:_|assets\/|files\/|images\/)/.test(name),
  );
  const pages = sources.filter((name) => name.endsWith(".md"));
  const tags = await Promise.all(
    sources.map((name) => pageCollections(join(src, name))),
  );
  const collections = existsSync(src) ? buildRegisteredNames(src) : [];
  const targets = {
    ...pathTargets(files, pages, templates),
    Collection: alternatives([...collections, ...tags.flat()]),
  };
  return { targets, watchedFiles: files.map((file) => join(src, file)) };
};
