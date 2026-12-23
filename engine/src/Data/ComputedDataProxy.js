import { createReadProxy } from "../Util/ReadProxy.js";
import { isPlainObject } from "./Merge.js";

// Liquid wraps errors thrown during property lookup, preserving the original.
export class PendingRead extends Error {
  constructor(dependency) {
    super("Pending computed data");
    this.dependency = dependency;
  }
}

// A field can return a branch without reading its children, even inside a
// new object or array. A later write replaces that branch, so don't publish
// the old reference. Inspect data properties only, never collection getters.
function checkResult(value, views, seen) {
  if (!value || typeof value !== "object") return;
  const dependencies = views.get(value);
  if (dependencies) throw new PendingRead(dependencies);
  if (!Array.isArray(value) && !isPlainObject(value)) return;
  if (seen.has(value)) return;
  seen.add(value);
  for (const key of Object.keys(value)) {
    checkResult(Object.getOwnPropertyDescriptor(value, key).value, views, seen);
  }
}

function isExtendingArrayIndex(part, length) {
  const index = Number(part);
  return (
    Number.isInteger(index) &&
    index >= length &&
    index < 0xffffffff &&
    String(index) === part
  );
}

function checkArrayLength(target, node, checkPresence) {
  if (!Array.isArray(target) || !node.children) return;
  // Array methods snapshot length before visiting indices. Wait only
  // for missing indices that can extend it, not edits within bounds.
  for (const part of node.children.keys()) {
    if (isExtendingArrayIndex(part, target.length)) checkPresence(part);
  }
}

function hasPendingDescendant(descendants, unfinished) {
  if (!descendants) return false;
  for (const key of descendants) {
    if (unfinished(key)) return true;
  }
  return false;
}

function lookupChildNode(node, root, key, collectionsReady, unfinished) {
  if (node === root && key === "collections" && !collectionsReady) {
    throw new PendingRead("collections");
  }
  const child = node.children?.get(key);
  if (!child) return;
  if (unfinished(child.field)) throw new PendingRead(child.field);
  if (hasPendingDescendant(child.descendants, unfinished)) return child;
}

function readObservedValue(target, key, child, observeChild) {
  const value = target[key];
  if (!child) return value;
  if (value == null || typeof value !== "object") {
    throw new PendingRead(child.descendants);
  }
  return observeChild(value, child);
}

export async function evaluateField(
  field,
  data,
  pending,
  root,
  current,
  collectionsReady,
) {
  const unfinished = (key) => key !== current && pending.has(key);
  let views;

  function observeChild(value, child) {
    const view = observe(value, child);
    if (!views) views = new WeakMap();
    views.set(view, child.descendants);
    return view;
  }

  // Only proxy branches with unfinished children. Reading page.fileSlug
  // must not wait for page.url when computing a permalink.
  function observe(target, node) {
    const lookup = (key) =>
      lookupChildNode(node, root, key, collectionsReady, unfinished);
    // Liquid checks scope membership before reading a value.
    const checkPresence = (key) => {
      const child = lookup(key);
      if (child && !Object.hasOwn(target, key)) {
        throw new PendingRead(child.descendants);
      }
    };
    return createReadProxy(target, {
      get(target, key) {
        if (key === "length") checkArrayLength(target, node, checkPresence);
        return readObservedValue(target, key, lookup(key), observeChild);
      },
      onRead: checkPresence,
      onOwnKeys() {
        if (hasPendingDescendant(node.descendants, unfinished)) {
          throw new PendingRead(node.descendants);
        }
      },
    });
  }
  const result = await field(observe(data, root));
  if (views && result && typeof result === "object") {
    checkResult(result, views, new WeakSet());
  }
  return result;
}
