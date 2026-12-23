import path from "node:path";

export default class ImagePath {
  /**
   * @param {string} id
   * @param {string} src
   * @param {number} width
   * @param {import("../types/index.d.ts").ImageFormat} format
   * @param {import("../types/index.d.ts").ImageOptions} [options]
   */
  static getFilename(id, src, width, format, options = {}) {
    if (typeof options.filenameFormat === "function") {
      let filename = options.filenameFormat(id, src, width, format, options);
      // if options.filenameFormat returns falsy, use fallback filename
      if(filename) {
        return filename;
      }
    }

    return `${id}-${width}.${format}`;
  }

  /**
   * @param {string} dir
   * @param {string} filename
   */
  static convertFilePathToUrl(dir, filename) {
    let src = path.join(dir, filename);
    return src.split(path.sep).join("/");
  }
}
