// Adapted from @11ty/eleventy-utils 2.0.7, Merge.js and IsPlainObject.js (MIT, engine/LICENSE).
const override = "override:";

/** @param {unknown} value @returns {value is Record<string, unknown>} */
export function isPlainObject(value) {
  if (value === null || typeof value !== "object") return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === null || prototype === Object.prototype;
}

/** @param {string} key */
function parseMergeKey(key) {
  const replace = key.startsWith(override);
  const name = replace ? key.slice(override.length) : key;
  if (name === "__proto__") throw new Error(`Reserved data key: ${name}`);
  return { name, replace };
}

/** @param {Record<string, unknown>} dest @param {Record<string, unknown>} source */
function mergePlainObject(dest, source) {
  for (const key of Object.keys(source)) {
    const { name, replace } = parseMergeKey(key);
    const current =
      !replace && Object.hasOwn(dest, name) ? dest[name] : undefined;
    dest[name] = mergeValue(current, source[key]);
  }
  return dest;
}

/** @param {unknown} target @param {unknown} source @returns {unknown} */
function mergeValue(target, source) {
  if (Array.isArray(target) && Array.isArray(source)) {
    return target.concat(source);
  }
  // Preserve the cascade's object branches unless explicitly overridden.
  if (!isPlainObject(source)) return isPlainObject(target) ? target : source;
  // Later layers write into this branch, never into the source object.
  return mergePlainObject(isPlainObject(target) ? target : {}, source);
}

/** @param {Record<string, unknown>} target */
function resolveTargetOverrides(target) {
  if (!isPlainObject(target)) return;
  for (const key in target) {
    const { name, replace } = parseMergeKey(key);
    if (!replace) continue;
    target[name] = target[key];
    delete target[key];
  }
}

/** @param {Record<string, unknown>} target @param {...unknown} sources @returns {Record<string, unknown>} */
export function mergeData(target, ...sources) {
  // JSON defaults can be the initial target rather than one of the sources.
  resolveTargetOverrides(target);
  let result = target;
  for (const source of sources) {
    if (!source) continue;
    const merged = mergeValue(result, source);
    if (isPlainObject(merged)) result = merged;
  }
  return result;
}
