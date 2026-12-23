import path from "node:path";
import { isExistingDir } from "#engine/util/helpers.js";
import {
  fileKey,
  resolveChildDir,
  toDir,
} from "#engine/util/path-normalizer.js";

/** @param {string} file */
const relative = (file) =>
  path.isAbsolute(file) ? path.relative(".", file) : file;

/**
 * @typedef {{ input?: string, output?: string, data?: string, includes?: string, layouts?: string }} DirectoryOptions
 */

export default class ProjectDirectories {
  input = "./";
  output = "./_site/";
  data = "./_data/";
  includes = "./_includes/";
  /** @type {string | undefined} */
  layouts;

  /** @param {DirectoryOptions} [options] */
  constructor({ input, output } = {}) {
    this.apply({ input, output });
  }

  /** @param {DirectoryOptions} options */
  apply({
    input,
    output,
    data = "_data",
    includes = "_includes",
    layouts = undefined,
  }) {
    if (input) {
      if (!isExistingDir(input)) {
        throw new Error(
          `Expected an existing input directory, got "${input}".`,
        );
      }
      this.input = toDir(relative(input));
    }
    if (output !== undefined) this.output = toDir(relative(output));
    // These paths are input-relative. An empty string means the input itself;
    // omitting layouts makes layout lookup use the includes directory.
    this.data = resolveChildDir(this.input, data);
    this.includes = resolveChildDir(this.input, includes);
    this.layouts =
      layouts === undefined ? undefined : resolveChildDir(this.input, layouts);
  }

  /** @param {string} filePath */
  isTemplateFile(filePath) {
    if (!filePath.startsWith(this.input)) return false;
    for (const dir of [this.layouts, this.includes, this.data]) {
      if (dir && dir !== this.input && filePath.startsWith(dir)) return false;
    }
    return true;
  }

  /** @param {string} file */
  getLayoutPath(file) {
    return fileKey(path.join(this.layouts || this.includes, file));
  }
}
