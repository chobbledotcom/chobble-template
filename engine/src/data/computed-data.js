import {
  evaluateField,
  PendingRead,
} from "#engine/data/computed-data-proxy.js";
import { dataPath, setPageData } from "#engine/data/data-path.js";
import { causes } from "#engine/errors.js";
import { getOrCreate } from "#engine/util/helpers.js";

/**
 * Computed field dependency resolver.
 * Match the writer's literal keys and path segments: a proxy sees "0" for both
 * cards[0] and cards.0, and "a.b" as one property for labels['a.b'].
 * Each page owns its field map and consumes it in place so a deferred pass
 * keeps only the fields still waiting on a collection or computed value.
 * Both JS and Liquid read the real page; only interrupted fields retry.
 *
 * @typedef {string[] | "collections"} DependencyKey
 * @typedef {{ field?: string[], descendants?: Set<string[]>, children?: Map<PropertyKey, PathNode> }} PathNode
 * @typedef {Map<string[], unknown>} PendingFields
 * @typedef {Map<string[], DependencyKey | Set<string[]> | undefined>} BlockedFields
 */

/** @type {() => PathNode} */
const createRootNode = () => ({ children: new Map() });
/** @type {() => BlockedFields} */
const createBlockedMap = () => new Map();
/** @param {unknown} field */
const asComputedFn = (field) =>
  /** @type {(data: Record<string, unknown>) => unknown} */ (field);

/**
 * @param {PathNode} root
 * @param {PathNode} node
 * @param {string} part
 * @param {string[]} key
 * @returns {PathNode}
 */
function nextNode(root, node, part, key) {
  if (node !== root) {
    if (!node.descendants) node.descendants = new Set();
    node.descendants.add(key);
  }
  if (!node.children) node.children = new Map();
  return getOrCreate(node.children, part, () => ({}));
}

/**
 * @param {PathNode} root
 * @param {string[]} parts
 * @param {string[]} key
 */
function insertPath(root, parts, key) {
  let node = root;
  for (const part of parts) {
    node = nextNode(root, node, part, key);
  }
  node.field = key;
}

/**
 * @param {Record<string, unknown>} data
 * @param {Iterable<string[]>} keys
 * @returns {PathNode}
 */
function indexFields(data, keys) {
  const root = createRootNode();
  for (const key of keys) {
    insertPath(root, dataPath(data, key), key);
  }
  return root;
}

/** @param {unknown} key */
const formatKey = (key) => (Array.isArray(key) ? key.join(".") : String(key));

/** @param {PendingFields} pending @returns {string[] | undefined} */
const firstPendingKey = (pending) => pending.keys().next().value;

/**
 * @param {PendingFields} pending
 * @param {BlockedFields} blocked
 * @returns {never}
 */
function throwCycleError(pending, blocked) {
  const chain = new Set();
  let key = firstPendingKey(pending);
  while (key && !chain.has(key)) {
    chain.add(key);
    const dependency = blocked.get(key);
    key =
      dependency instanceof Set
        ? [...dependency].find((child) => child !== key && pending.has(child))
        : dependency === "collections"
          ? undefined
          : dependency;
  }
  throw new Error(
    `Circular computed data dependency: ${[...chain, key].map(formatKey).join(" -> ")}`,
  );
}

/**
 * @param {DependencyKey | Set<string[]> | undefined} dependency
 * @param {PendingFields} pending
 * @param {boolean} collectionsReady
 */
function isBlocked(dependency, pending, collectionsReady) {
  if (dependency === "collections") return !collectionsReady;
  if (!dependency || dependency instanceof Set) return false;
  return pending.has(dependency);
}

/**
 * @param {string[]} key
 * @param {Record<string, unknown>} data
 * @param {PendingFields} pending
 * @param {PathNode} paths
 * @param {BlockedFields} blocked
 * @param {boolean} collectionsReady
 */
async function evaluateEntry(
  key,
  data,
  pending,
  paths,
  blocked,
  collectionsReady,
) {
  const field = pending.get(key);
  try {
    if (typeof field === "function") {
      const result = await evaluateField(
        asComputedFn(field),
        data,
        pending,
        paths,
        key,
        collectionsReady,
      );
      setPageData(data, key, result);
    } else if (field !== undefined) {
      setPageData(data, key, field);
    }
    pending.delete(key);
    blocked.delete(key);
  } catch (error) {
    const read = causes(error).find((cause) => cause instanceof PendingRead);
    if (!read) throw error;
    blocked.set(key, read.dependency);
  }
}

/**
 * @param {Record<string, unknown>} data
 * @param {PendingFields} pending
 * @param {PathNode} paths
 * @param {BlockedFields} blocked
 * @param {boolean} collectionsReady
 */
async function runPass(data, pending, paths, blocked, collectionsReady) {
  for (const key of pending.keys()) {
    if (isBlocked(blocked.get(key), pending, collectionsReady)) continue;
    await evaluateEntry(key, data, pending, paths, blocked, collectionsReady);
  }
}

/** @param {BlockedFields} blocked */
function hasPendingCollections(blocked) {
  return blocked.values().some((path) => path === "collections");
}

/**
 * @param {Record<string, unknown>} data
 * @param {PendingFields} pending
 * @param {PathNode} paths
 * @param {BlockedFields} blocked
 * @param {boolean} collectionsReady
 * @returns {Promise<(() => Promise<unknown>) | undefined>}
 */
async function runComputed(data, pending, paths, blocked, collectionsReady) {
  while (pending.size) {
    const beforeCount = Number(pending.size);
    await runPass(data, pending, paths, blocked, collectionsReady);
    if (beforeCount !== pending.size) continue;
    if (!collectionsReady && hasPendingCollections(blocked)) {
      return () => runComputed(data, pending, paths, blocked, true);
    }
    throwCycleError(pending, blocked);
  }
}

/**
 * @param {Record<string, unknown>} data
 * @param {PendingFields} pending
 */
export function resolveComputed(data, pending) {
  return runComputed(
    data,
    pending,
    indexFields(data, pending.keys()),
    createBlockedMap(),
    false,
  );
}
