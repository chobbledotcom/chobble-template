import path from "node:path";

/**
 * @param {string} id
 * @param {string} src
 * @param {number} width
 * @param {import("../types/index.d.ts").ImageFormat} format
 * @param {import("../types/index.d.ts").ImageOptions} [options]
 */
export function getFilename(id, src, width, format, options = {}) {
  if (typeof options.filenameFormat === "function") {
    const filename = options.filenameFormat(id, src, width, format, options);
    // if options.filenameFormat returns falsy, use fallback filename
    if (filename) return filename;
  }

  return `${id}-${width}.${format}`;
}

/**
 * @param {string} dir
 * @param {string} filename
 */
export const convertFilePathToUrl = (dir, filename) =>
  path.join(dir, filename).split(path.sep).join("/");
