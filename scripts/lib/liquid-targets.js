import { existsSync } from "node:fs";
import { posix } from "node:path";
import { globSync } from "tinyglobby";
import { buildRegisteredNames } from "#eleventy/validate-collections.js";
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

/** @param {string[]} files @param {string[]} pages @param {string[]} templates @returns {Omit<Targets, "Collection">} */
const pathTargets = (files, pages, templates) => {
  const includes = beneath(templates, "_includes/").flatMap((name) =>
    name.endsWith(".liquid") ? withStem(name) : [name],
  );
  return {
    ...imageTargets(files),
    Download: alternatives(files.flatMap((name) => [name, `/${name}`])),
    Include: alternatives(includes),
    Snippet: alternatives(contentNames(pages, "snippets/")),
    Category: alternatives(contentNames(pages, "guide-categories/")),
    Item: alternatives(itemPaths(pages)),
    Layout: alternatives(beneath(templates, "_layouts/").flatMap(withStem)),
  };
};

/** Keep site files out of the module cache: a new project after a rename
 * must have a different config identity, even for unchanged referring pages.
 * @param {string} src */
export const siteTargets = (src) => {
  const files = globSync("**/*", { cwd: src, onlyFiles: true }).sort();
  const templates = files.filter((name) => /\.(?:html|liquid|md)$/.test(name));
  const pages = templates.filter(
    (name) =>
      name.endsWith(".md") && !/^(?:_|assets\/|files\/|images\/)/.test(name),
  );
  const collections = existsSync(src) ? buildRegisteredNames(src) : [];
  const targets = {
    ...pathTargets(files, pages, templates),
    Collection: alternatives(collections),
  };
  return { targets, watchedFiles: files.map((file) => join(src, file)) };
};
