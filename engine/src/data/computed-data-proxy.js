import { isPlainObject } from "#engine/data/merge.js";
import { createReadProxy } from "#engine/util/read-proxy.js";

/**
 * Dependency-tracking read proxy for computed fields.
 * Liquid wraps errors thrown during property lookup, preserving the original.
 * A field can return a branch without reading its children (even inside a new
 * object or array); inspect data properties only, never collection getters.
 * Array methods snapshot length before visiting indices, so wait only for
 * missing indices that can extend it, not edits within bounds.
 * Only proxy branches with unfinished children so reading page.fileSlug does
 * not wait for page.url when computing a permalink.
 *
 * @typedef {import("#engine/data/computed-data.js").PathNode} PathNode
 * @typedef {import("#engine/data/computed-data.js").PendingFields} PendingFields
 * @typedef {import("#engine/data/computed-data.js").DependencyKey | Set<string[]> | undefined} PendingDependency
 */

/** @type {() => WeakMap<object, Set<string[]> | undefined>} */
const createViewMap = () => new WeakMap();

export class PendingRead extends Error {
  /** @param {PendingDependency} dependency */
  constructor(dependency) {
    super("Pending computed data");
    this.dependency = dependency;
  }
}

/**
 * @param {unknown} value
 * @param {WeakMap<object, Set<string[]> | undefined>} views
 * @param {WeakSet<object>} seen
 */
function checkResult(value, views, seen) {
  if (!value || typeof value !== "object") return;
  const dependencies = views.get(value);
  if (dependencies) throw new PendingRead(dependencies);
  if (!Array.isArray(value) && !isPlainObject(value)) return;
  if (seen.has(value)) return;
  seen.add(value);
  for (const key of Object.keys(value)) {
    checkResult(
      Object.getOwnPropertyDescriptor(value, key)?.value,
      views,
      seen,
    );
  }
}

/**
 * @param {PropertyKey} part
 * @param {number} length
 */
function isExtendingArrayIndex(part, length) {
  const index = Number(part);
  return (
    Number.isInteger(index) &&
    index >= length &&
    index < 0xffffffff &&
    String(index) === part
  );
}

/**
 * @param {object} target
 * @param {PathNode} node
 * @param {(key: PropertyKey) => void} checkPresence
 */
function checkArrayLength(target, node, checkPresence) {
  if (!Array.isArray(target) || !node.children) return;
  for (const part of node.children.keys()) {
    if (isExtendingArrayIndex(part, target.length)) checkPresence(part);
  }
}

/**
 * @param {Set<string[]> | undefined} descendants
 * @param {(key: string[]) => boolean} unfinished
 */
function hasPendingDescendant(descendants, unfinished) {
  if (!descendants) return false;
  for (const key of descendants) {
    if (unfinished(key)) return true;
  }
  return false;
}

/**
 * @param {PathNode} node
 * @param {PathNode} root
 * @param {PropertyKey} key
 * @param {boolean} collectionsReady
 * @param {(key: string[]) => boolean} unfinished
 * @returns {PathNode | undefined}
 */
function lookupChildNode(node, root, key, collectionsReady, unfinished) {
  if (node === root && key === "collections" && !collectionsReady) {
    throw new PendingRead("collections");
  }
  const child = node.children?.get(key);
  if (!child) return;
  if (child.field && unfinished(child.field)) {
    throw new PendingRead(child.field);
  }
  if (hasPendingDescendant(child.descendants, unfinished)) return child;
}

/**
 * @param {object} target
 * @param {PropertyKey} key
 * @param {PathNode | undefined} child
 * @param {(value: object, child: PathNode) => object} observeChild
 * @returns {unknown}
 */
function readObservedValue(target, key, child, observeChild) {
  const value = Reflect.get(target, key);
  if (!child) return value;
  if (value == null || typeof value !== "object") {
    throw new PendingRead(child.descendants);
  }
  return observeChild(value, child);
}

/**
 * @param {(data: Record<string, unknown>) => unknown} field
 * @param {object} proxy
 */
const invokeField = (field, proxy) =>
  /** @type {(data: object) => unknown} */ (field)(proxy);

/**
 * @param {(data: Record<string, unknown>) => unknown} field
 * @param {Record<string, unknown>} data
 * @param {PendingFields} pending
 * @param {PathNode} root
 * @param {string[]} current
 * @param {boolean} collectionsReady
 */
export async function evaluateField(
  field,
  data,
  pending,
  root,
  current,
  collectionsReady,
) {
  /** @param {string[]} key */
  const unfinished = (key) => key !== current && pending.has(key);
  const views = createViewMap();

  /**
   * @param {object} value
   * @param {PathNode} child
   */
  function observeChild(value, child) {
    const view = observe(value, child);
    views.set(view, child.descendants);
    return view;
  }

  /**
   * @param {object} target
   * @param {PathNode} node
   */
  function observe(target, node) {
    /** @param {PropertyKey} key */
    const lookup = (key) =>
      lookupChildNode(node, root, key, collectionsReady, unfinished);
    /** @param {PropertyKey} key */
    const checkPresence = (key) => {
      const child = lookup(key);
      if (child && !Object.hasOwn(target, key)) {
        throw new PendingRead(child.descendants);
      }
    };
    return createReadProxy(target, {
      get(obj, key) {
        if (key === "length") checkArrayLength(obj, node, checkPresence);
        return readObservedValue(obj, key, lookup(key), observeChild);
      },
      onRead: checkPresence,
      onOwnKeys() {
        if (hasPendingDescendant(node.descendants, unfinished)) {
          throw new PendingRead(node.descendants);
        }
      },
    });
  }
  const result = await invokeField(field, observe(data, root));
  if (result && typeof result === "object") {
    checkResult(result, views, new WeakSet());
  }
  return result;
}
