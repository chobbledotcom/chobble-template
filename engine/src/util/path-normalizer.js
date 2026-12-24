import { isAbsolute, posix, relative, sep } from "node:path";

/** @param {string} file */
export const normalizeSeparators = (file) =>
  sep === "/" ? file : file.replaceAll(sep, "/");

// Discovery, layout lookup, imports and watch events share these cache keys.
// Preserve parent and absolute paths; only project-local files take a ./ prefix.
/** @param {string} file */
export function fileKey(file) {
  const key = normalizeSeparators(file);
  if (key === "." || key === "..") return `${key}/`;
  return key.startsWith("./") || key.startsWith("../") || isAbsolute(key)
    ? key
    : `./${key}`;
}

/** @param {string} file */
export const stripDotSlash = (file) =>
  file.startsWith("./") ? file.slice(2) : file;

/** @param {string} parent @param {string} child */
export function dirContains(parent, child) {
  const rel = relative(parent, child);
  return rel !== ".." && !rel.startsWith(`..${sep}`) && !isAbsolute(rel);
}

/** @param {string} dir */
export function toDir(dir) {
  const normalized = fileKey(posix.normalize(normalizeSeparators(dir)));
  return normalized.endsWith("/") ? normalized : `${normalized}/`;
}

/** @param {string} [prefix] */
export const normalizePathPrefix = (prefix = "/") =>
  posix.join("/", prefix, "/");

/**
 * Resolve a child directory relative to an already-normalized base directory.
 * @param {string} baseDir
 * @param {string | undefined} child
 */
export const resolveChildDir = (baseDir, child) =>
  toDir(posix.join(baseDir, child === undefined ? "" : child));
