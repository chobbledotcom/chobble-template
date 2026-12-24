import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, isAbsolute, posix as path, resolve } from "node:path";
import { BuildError } from "#engine/errors.js";
import {
  dirContains,
  fileKey,
  normalizeSeparators,
} from "#engine/util/path-normalizer.js";

// Only default routes need a numbered directory. Authored permalinks already
// have access to the pagination alias and page number.
/**
 * @param {string} dir
 * @param {string} name
 * @param {number | undefined} pageNumber
 */
export function defaultPermalink(dir, name, pageNumber) {
  const part = pageNumber ? String(pageNumber) : "";

  const folder = name === "index" || name === path.basename(dir) ? "" : name;
  return path.join(dir, folder, part, "index.html");
}

/**
 * @param {unknown} outputPath
 * @param {string} outputDir
 * @param {string} inputPath
 */
export function assertOutputPath(outputPath, outputDir, inputPath) {
  if (
    typeof outputPath !== "string" ||
    !outputPath ||
    outputPath.includes("\0")
  ) {
    throw new BuildError(
      `Invalid output path for "${inputPath}": ${outputPath}`,
    );
  }
  const root = resolve(outputDir);
  const target = resolve(normalizeSeparators(outputPath));
  if (target === root || !dirContains(root, target)) {
    throw new BuildError(
      `Output path "${outputPath}" for "${inputPath}" must stay inside "${outputDir}".`,
    );
  }
  return target;
}

/**
 * @param {string} outputPath
 * @param {string} outputDir
 * @param {string} inputPath
 * @param {string} content
 */
export function writeOutputFile(outputPath, outputDir, inputPath, content) {
  assertOutputPath(outputPath, outputDir, inputPath);
  // Synchronous writes keep concurrent renders from exhausting file descriptors.
  mkdirSync(dirname(outputPath), { recursive: true });
  writeFileSync(outputPath, content);
}

/**
 * @param {unknown} permalink
 * @param {string} outputDir
 * @returns {{ url: string | false, outputPath: string | false }}
 */
export function outputLocations(permalink, outputDir) {
  if (permalink === false) return { url: false, outputPath: false };
  if (typeof permalink !== "string" || !permalink) {
    throw new Error("Expected a non-empty permalink string or false.");
  }
  if (permalink.includes("\0")) {
    throw new Error(`Permalink contains an invalid null byte: ${permalink}`);
  }

  const link = permalink.endsWith("/") ? `${permalink}index.html` : permalink;
  const file = path.normalize(normalizeSeparators(link).replace(/^\/+/, ""));
  if (
    !file ||
    file === "." ||
    file === ".." ||
    file.startsWith("../") ||
    isAbsolute(file)
  ) {
    throw new Error(
      `Permalink must stay inside the output directory: ${permalink}`,
    );
  }
  return {
    url: `/${file}`.replace(/\/index(?:\.html)?$/, "/"),
    outputPath: fileKey(path.join(outputDir, file)),
  };
}
