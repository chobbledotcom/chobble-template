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

/*
 * Does not mutate, returns new Object.
 */
/** @param {Record<string, unknown>} unordered */
export const getSortedObject = (unordered) =>
  Object.fromEntries(
    Object.keys(unordered)
      .sort()
      .map((key) => [key, unordered[key]]),
  );

/** @param {string} url */
export const isRemoteUrl = (url) => {
  const parsed = URL.parse(url);
  return parsed?.protocol === "https:" || parsed?.protocol === "http:";
};
