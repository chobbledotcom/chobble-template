import { getIncludedCollectionNames } from "../Data/CollectionNames.js";
import { pathParts } from "../Data/DataPath.js";
import { BuildError } from "../Errors.js";
import { DependencyMap } from "./DependencyMap.js";
import { createReadProxy } from "./ReadProxy.js";

// Template keys are the same ./paths used by discovery and watch events.
const PREFIX = "collection:";
const ALL = `${PREFIX}all`;
const BASIC = "basic";
const CONFIGURED = "configured";

function paginationSource(key) {
  if (typeof key !== "string") return;
  const [root, name] = pathParts(key);
  if (root === "collections") return name;
}

// Rebuild from the current data cascade. Keeping old publication edges would
// cause a page that left a tag to keep invalidating its former consumers.
export class TemplateDepGraph {
  #links = new DependencyMap();
  #readers = new Set();

  #addEntry({ inputPath, data }, collections) {
    const links = this.#links;
    const source = paginationSource(data.pagination?.data);
    const custom =
      source && source !== "all" && Object.hasOwn(collections, source);
    if (!source) {
      links.link(BASIC, inputPath);
    } else {
      // A callback can query any tag, not just the one sharing its name.
      if (custom) {
        links.link(inputPath, BASIC);
        links.link(CONFIGURED, inputPath);
      }
      links.link(inputPath, PREFIX + source);
    }
    for (const name of getIncludedCollectionNames(data)) {
      this.#linkPublishedTag(
        inputPath,
        data,
        name,
        source,
        custom,
        collections,
      );
    }
  }

  #linkPublishedTag(inputPath, data, name, source, custom, collections) {
    if (source === name) {
      // collections.all is snapshotted before its own paginators run.
      if (name === "all") return;
      throw new BuildError(
        `Pagination in ${inputPath} both consumes and publishes ${data.pagination.data}`,
      );
    }
    const tag = PREFIX + name;
    if (source !== "all" && tag !== ALL && !Object.hasOwn(collections, name)) {
      this.#links.link(custom ? CONFIGURED : BASIC, tag);
    }
    this.#links.link(tag, inputPath);
  }

  constructor(entries, collections) {
    this.#links.link(ALL, CONFIGURED);
    this.#links.link(CONFIGURED, BASIC);
    for (const entry of entries) this.#addEntry(entry, collections);
    for (const name of Object.keys(collections)) {
      if (name !== "all") this.#links.link(CONFIGURED, PREFIX + name);
    }
  }

  #pushIfUnseen(stack, seen, key) {
    if (seen.has(key)) return false;
    seen.add(key);
    stack.push({ key, inputs: this.#links.get(key).inputs.values() });
    return true;
  }

  #stepFrame(stack, seen, entries) {
    const { key, inputs } = stack.at(-1);
    const input = inputs.next();
    if (!input.done) {
      this.#pushIfUnseen(stack, seen, input.value);
      return;
    }
    stack.pop();
    if (key === BASIC || key === CONFIGURED) return;
    return key.startsWith(PREFIX) ? key.slice(PREFIX.length) : entries.get(key);
  }

  *#walkFrom(start, seen, entries) {
    const stack = [];
    if (!this.#pushIfUnseen(stack, seen, start)) return;
    while (stack.length) {
      const value = this.#stepFrame(stack, seen, entries);
      if (value !== undefined) yield value;
    }
  }

  *order(entries) {
    const seen = new Set();
    // Start at final consumers, then cover any rootless cycles. Finish each
    // input before its consumer, preserving registration order among siblings.
    for (const rootsOnly of [true, false]) {
      for (const [start, node] of this.#links) {
        if (rootsOnly && node.consumers.size) continue;
        yield* this.#walkFrom(start, seen, entries);
      }
    }
  }

  // Includes, computed fields and layouts can choose a collection dynamically.
  // Keep those reads out of pagination ordering: a page can list its own tag.
  observeCollections({ inputPath, data }, collections) {
    const source = paginationSource(data.pagination?.data);
    const record = (key) => {
      if (typeof key === "string" && key !== source)
        this.#readers.add(inputPath);
    };
    return createReadProxy(collections, {
      get(target, key) {
        record(key);
        return target[key];
      },
      onRead: record,
      onOwnKeys: () => {
        this.#readers.add(inputPath);
      },
    });
  }

  // Custom collections can depend on any member. Refresh their readers and
  // downstream paginators, including consumers of tags a changed page left.
  select(changed, previous) {
    const write = new Set(changed);
    for (const path of previous.#readers) write.add(path);
    for (const key of write) {
      previous.#links.addConsumers(key, write);
      this.#links.addConsumers(key, write);
    }
    return write;
  }
}
