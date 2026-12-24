import picomatch from "picomatch";
import { glob } from "tinyglobby";
import { fileKey, stripDotSlash } from "#engine/util/path-normalizer.js";

// tinyglobby resolves parent paths itself. Keep its project-relative names
// until the boundary where the engine expects a leading ./ on each file.
/** @param {string} pattern @param {string[]} [ignore] @param {string} [cwd] */
export async function findFiles(pattern, ignore, cwd = ".") {
  const paths = await glob(pattern, {
    cwd,
    ignore,
    dot: true,
    caseSensitiveMatch: false,
    expandDirectories: false,
  });
  return paths.map(fileKey);
}

/** @param {string[]} patterns */
export function compileGlobs(patterns) {
  const match = picomatch(patterns.map(stripDotSlash), {
    dot: true,
    nocase: true,
    posix: true,
  });
  /** @param {string} file */
  return (file) => match(stripDotSlash(file));
}
