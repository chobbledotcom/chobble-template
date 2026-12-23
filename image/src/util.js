import { createHash } from "node:crypto";

/** @param {...(string | Buffer)} parts */
export const createHashSync = (...parts) => {
  const hash = createHash("sha256");
  for (const part of parts) hash.update(part);
  return hash.digest("base64url");
};

/**
 * @param {unknown} value
 * @returns {value is Record<string, unknown>}
 */
export const isPlainObject = (value) =>
  Object.prototype.toString.call(value) === "[object Object]";

/** @param {string} filePath */
export const addLeadingDotSlash = (filePath) => {
  const normalized = filePath.replaceAll("\\", "/");
  return normalized.startsWith("./") || normalized.startsWith("../")
    ? normalized
    : `./${normalized}`;
};

export default class Util {
  /*
   * Does not mutate, returns new Object.
   */
  /** @param {Record<string, unknown>} unordered */
  static getSortedObject(unordered) {
    let keys = Object.keys(unordered).sort();
    /** @type {Record<string, unknown>} */
    let obj = {};
    for(let key of keys) {
      obj[key] = unordered[key];
    }
    return obj;
  }

  /** @param {string} url */
  static isRemoteUrl(url) {
    try {
      const validUrl = new URL(url);

      return validUrl.protocol === "https:" || validUrl.protocol === "http:";
    // eslint-disable-next-line no-unused-vars
    } catch(e) {
      // invalid url OR local path
      return false;
    }
  }
}
