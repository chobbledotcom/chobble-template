import { statSync } from "node:fs";
import path from "node:path";
import { fileKey, toDir } from "./PathNormalizer.js";

const relative = (file) =>
  path.isAbsolute(file) ? path.relative(".", file) : file;

export default class ProjectDirectories {
  input = "./";
  output = "./_site/";

  constructor({ input, output }) {
    this.apply({ input, output });
  }

  apply({
    input,
    output,
    data = "_data",
    includes = "_includes",
    layouts = undefined,
  }) {
    if (input) {
      if (!statSync(input, { throwIfNoEntry: false })?.isDirectory()) {
        throw new Error(
          `Expected an existing input directory, got "${input}".`,
        );
      }
      this.input = toDir(relative(input));
    }
    if (output !== undefined) this.output = toDir(relative(output));
    // These paths are input-relative. An empty string means the input itself;
    // omitting layouts makes layout lookup use the includes directory.
    const child = (dir) => toDir(path.join(this.input, dir || ""));
    this.data = child(data);
    this.includes = child(includes);
    this.layouts = layouts === undefined ? undefined : child(layouts);
  }

  isTemplateFile(filePath) {
    if (!filePath.startsWith(this.input)) return false;
    for (const dir of [this.layouts, this.includes, this.data]) {
      if (dir && dir !== this.input && filePath.startsWith(dir)) return false;
    }
    return true;
  }

  getLayoutPath(file) {
    return fileKey(path.join(this.layouts || this.includes, file));
  }
}
