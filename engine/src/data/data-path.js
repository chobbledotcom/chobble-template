/** @param {RegExpExecArray} match */
const matchSegment = (match) => {
  const unquoted = match[1] === undefined ? match[4] : match[1];
  if (unquoted !== undefined) return unquoted;
  const quoted = match[2] === undefined ? match[3] : match[2];
  return quoted.replace(/\\(.)/g, "$1");
};

/** @type {() => string[]} */
const emptyParts = () => [];

// File names arrive as literal segments. Authored paths also allow dotted
// names, numeric indices and quoted keys such as collections['news.uk'].
/** @param {string} key */
export function pathParts(key) {
  if (!key.includes("[")) return key.split(".");
  let parts = emptyParts();
  const segment =
    /(?:^|\.)([^.[\]]+)|\[(?:"((?:[^"\\]|\\.)*)"|'((?:[^'\\]|\\.)*)'|([^[\]'"]+))\]/y;
  while (segment.lastIndex < key.length) {
    const match = segment.exec(key);
    if (!match) throw new Error(`Invalid data path: ${key}`);
    parts = [...parts, matchSegment(match)];
  }
  return parts;
}

/** @param {unknown} data @param {string | string[]} key */
export function isDirect(data, key) {
  return (
    !Array.isArray(key) &&
    (!/[.[]/.test(key) ||
      (data != null && typeof data === "object" && Object.hasOwn(data, key)))
  );
}

/** @param {unknown} data @param {string | string[]} key @returns {string[]} */
export function dataPath(data, key) {
  if (Array.isArray(key)) return key;
  return isDirect(data, key) ? [key] : pathParts(key);
}

/** @param {unknown} data @param {string | string[]} key @returns {unknown} */
export function getData(data, key) {
  let current = data;
  for (const part of dataPath(current, key)) {
    if (current == null || typeof current !== "object") return;
    current = Reflect.get(current, part);
  }
  return current;
}

/** @param {string} key */
function checkKey(key) {
  if (key === "__proto__" || key === "constructor" || key === "prototype") {
    throw new Error(`Reserved data key: ${key}`);
  }
}

// The cascade shares arrays between inputs, and pagination shares object
// branches too. Only copy ancestors of writes. The page object itself is
// private and must stay live for URL getters after collection indexing.
/** @param {Record<string, unknown>} data @param {string | string[]} key @param {unknown} value */
export function setPageData(data, key, value) {
  setData(data, key, value, true);
}

/** @param {unknown} existing @param {string} nextPart @param {boolean} isolate @returns {object} */
function resolveBranchValue(existing, nextPart, isolate) {
  if (existing === null || typeof existing !== "object") {
    return /^(0|[1-9]\d*)$/.test(nextPart) ? [] : {};
  }
  if (!isolate) return existing;
  return Array.isArray(existing) ? existing.slice() : { ...existing };
}

/** @param {object} target @param {string} part @param {string} nextPart @param {boolean} isolate @returns {object} */
function ensureChildBranch(target, part, nextPart, isolate) {
  const existing = Object.hasOwn(target, part)
    ? Reflect.get(target, part)
    : undefined;
  const child = resolveBranchValue(existing, nextPart, isolate);
  if (child !== existing) Reflect.set(target, part, child);
  return child;
}

/** @param {object} data @returns {object} */
const asDataObject = (data) => data;

/** @param {Record<string, unknown>} data @param {string | string[]} key @param {unknown} value */
export function setData(data, key, value, isolate = false) {
  const parts = dataPath(data, key);
  for (const part of parts) checkKey(part);
  let current = asDataObject(data);
  for (let i = 0; i < parts.length - 1; i++) {
    const part = parts[i];
    const shouldIsolate = isolate && (i !== 0 || part !== "page");
    current = ensureChildBranch(current, part, parts[i + 1], shouldIsolate);
  }
  Reflect.set(current, parts[parts.length - 1], value);
}
