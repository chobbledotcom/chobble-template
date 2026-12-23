import { createHash } from "node:crypto";

export const createHashSync = (...parts) => {
  const hash = createHash("sha256");
  for (const part of parts) hash.update(part);
  return hash.digest("base64url");
};

export const isPlainObject = (value) =>
  Object.prototype.toString.call(value) === "[object Object]";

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
  static getSortedObject(unordered) {
    let keys = Object.keys(unordered).sort();
    let obj = {};
    for(let key of keys) {
      obj[key] = unordered[key];
    }
    return obj;
  }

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
