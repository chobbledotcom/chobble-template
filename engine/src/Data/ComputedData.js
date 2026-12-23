import { causes } from "../Errors.js";
import { evaluateField, PendingRead } from "./ComputedDataProxy.js";
import { dataPath, setPageData } from "./DataPath.js";

function nextNode(root, node, part, key) {
  if (node !== root) {
    if (!node.descendants) node.descendants = new Set();
    node.descendants.add(key);
  }
  if (!node.children) node.children = new Map();
  if (!node.children.has(part)) node.children.set(part, {});
  return node.children.get(part);
}

function insertPath(root, parts, key) {
  let node = root;
  for (const part of parts) {
    node = nextNode(root, node, part, key);
  }
  node.field = key;
}

// Match the writer's literal keys and path segments. A proxy sees "0" for
// both cards[0] and cards.0, and "a.b" as one property for labels['a.b'].
function indexFields(data, keys) {
  const root = { children: new Map() };
  for (const key of keys) {
    insertPath(root, dataPath(data, key), key);
  }
  return root;
}

const formatKey = (key) => (Array.isArray(key) ? key.join(".") : String(key));

function throwCycleError(pending, blocked) {
  const chain = new Set();
  let key = pending.keys().next().value;
  while (!chain.has(key)) {
    chain.add(key);
    const dependency = blocked.get(key);
    key =
      dependency instanceof Set
        ? [...dependency].find((child) => child !== key && pending.has(child))
        : dependency;
  }
  throw new Error(
    `Circular computed data dependency: ${[...chain, key].map(formatKey).join(" -> ")}`,
  );
}

function isBlocked(dependency, pending, collectionsReady) {
  return (
    pending.has(dependency) ||
    (!collectionsReady && dependency === "collections")
  );
}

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
        field,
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

async function runPass(data, pending, paths, blocked, collectionsReady) {
  for (const key of pending.keys()) {
    if (isBlocked(blocked.get(key), pending, collectionsReady)) continue;
    await evaluateEntry(key, data, pending, paths, blocked, collectionsReady);
  }
}

function hasPendingCollections(blocked) {
  return blocked.values().some((path) => path === "collections");
}

async function runComputed(data, pending, paths, blocked, collectionsReady) {
  while (pending.size) {
    const before = pending.size;
    await runPass(data, pending, paths, blocked, collectionsReady);
    if (before !== pending.size) continue;
    if (!collectionsReady && hasPendingCollections(blocked)) {
      return () => runComputed(data, pending, paths, blocked, true);
    }
    throwCycleError(pending, blocked);
  }
}

// Each page owns its field map. Consume it in place so a deferred pass keeps
// only the fields that still need a collection or another computed value.
export function resolveComputed(data, pending) {
  const paths = indexFields(data, pending.keys());
  const blocked = new Map();
  // Both JS and Liquid read the real page. Only retry interrupted fields,
  // including reads through filters, dynamic keys and nested includes.
  return runComputed(data, pending, paths, blocked, false);
}
