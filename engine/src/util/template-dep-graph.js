import { getIncludedCollectionNames } from "#engine/data/collection-names.js";
import { pathParts } from "#engine/data/data-path.js";
import { BuildError } from "#engine/errors.js";
import { paginationOf } from "#engine/pagination.js";
import { DependencyMap } from "#engine/util/dependency-map.js";
import { createReadProxy } from "#engine/util/read-proxy.js";

// Template keys are the same ./paths used by discovery and watch events.
const PREFIX = "collection:";
const ALL = `${PREFIX}all`;
const BASIC = "basic";
const CONFIGURED = "configured";

/**
 * @typedef {import("#engine/template-map.js").TemplateEntry} TemplateEntry
 * @typedef {{ key: string, inputs: SetIterator<string> }} WalkFrame
 */

/** @param {unknown} key */
function paginationSource(key) {
  if (typeof key !== "string") return;
  const [root, name] = pathParts(key);
  if (root === "collections") return name;
}

// Rebuild from the current data cascade. Keeping old publication edges would
// cause a page that left a tag to keep invalidating its former consumers.
export class TemplateDepGraph {
  #links = new DependencyMap();
  /** @type {Set<string>} */
  #readers = new Set();

  /**
   * @param {TemplateEntry} entry
   * @param {Record<string, unknown>} collections
   */
  #addEntry({ inputPath, data }, collections) {
    const links = this.#links;
    const paginationData = paginationOf(data)?.data;
    const source = paginationSource(paginationData);
    const custom = Boolean(
      source && source !== "all" && Object.hasOwn(collections, source),
    );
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
        paginationData,
        name,
        source,
        custom,
        collections,
      );
    }
  }

  /**
   * @param {string} inputPath
   * @param {unknown} paginationData
   * @param {string} name
   * @param {string | undefined} source
   * @param {boolean} custom
   * @param {Record<string, unknown>} collections
   */
  #linkPublishedTag(
    inputPath,
    paginationData,
    name,
    source,
    custom,
    collections,
  ) {
    if (source === name) {
      // collections.all is snapshotted before its own paginators run.
      if (name === "all") return;
      throw new BuildError(
        `Pagination in ${inputPath} both consumes and publishes ${paginationData}`,
      );
    }
    const tag = PREFIX + name;
    if (source !== "all" && tag !== ALL && !Object.hasOwn(collections, name)) {
      this.#links.link(custom ? CONFIGURED : BASIC, tag);
    }
    this.#links.link(tag, inputPath);
  }

  /**
   * @param {Iterable<TemplateEntry>} entries
   * @param {Record<string, unknown>} collections
   */
  constructor(entries, collections) {
    this.#links.link(ALL, CONFIGURED);
    this.#links.link(CONFIGURED, BASIC);
    for (const entry of entries) this.#addEntry(entry, collections);
    for (const name of Object.keys(collections)) {
      if (name !== "all") this.#links.link(CONFIGURED, PREFIX + name);
    }
  }

  /**
   * @param {WalkFrame[]} stack
   * @param {Set<string>} seen
   * @param {string} key
   */
  #pushIfUnseen(stack, seen, key) {
    if (seen.has(key)) return false;
    seen.add(key);
    const node = this.#links.get(key);
    if (!node) return false;
    stack.push({ key, inputs: node.inputs.values() });
    return true;
  }

  /**
   * @param {WalkFrame[]} stack
   * @param {Set<string>} seen
   * @param {Map<string, TemplateEntry>} entries
   * @returns {string | TemplateEntry | undefined}
   */
  #stepFrame(stack, seen, entries) {
    const frame = stack[stack.length - 1];
    const input = frame.inputs.next();
    if (!input.done) {
      this.#pushIfUnseen(stack, seen, input.value);
      return;
    }
    stack.pop();
    const { key } = frame;
    if (key === BASIC || key === CONFIGURED) return;
    return key.startsWith(PREFIX) ? key.slice(PREFIX.length) : entries.get(key);
  }

  /**
   * @param {string} start
   * @param {Set<string>} seen
   * @param {Map<string, TemplateEntry>} entries
   * @returns {Generator<string | TemplateEntry>}
   */
  *#walkFrom(start, seen, entries) {
    /** @type {WalkFrame[]} */
    const stack = [];
    if (!this.#pushIfUnseen(stack, seen, start)) return;
    while (stack.length) {
      const value = this.#stepFrame(stack, seen, entries);
      if (value !== undefined) yield value;
    }
  }

  /**
   * @param {Map<string, TemplateEntry>} entries
   * @returns {Generator<string | TemplateEntry>}
   */
  *order(entries) {
    /** @type {Set<string>} */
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
  /**
   * @param {TemplateEntry} entry
   * @param {Record<string, unknown>} collections
   */
  observeCollections({ inputPath, data }, collections) {
    const source = paginationSource(paginationOf(data)?.data);
    /** @param {PropertyKey} key */
    const record = (key) => {
      if (typeof key === "string" && key !== source)
        this.#readers.add(inputPath);
    };
    return createReadProxy(collections, {
      get(target, key) {
        record(key);
        return target[/** @type {string} */ (key)];
      },
      onRead: record,
      onOwnKeys: () => {
        this.#readers.add(inputPath);
      },
    });
  }

  // Custom collections can depend on any member. Refresh their readers and
  // downstream paginators, including consumers of tags a changed page left.
  /**
   * @param {Iterable<string>} changed
   * @param {TemplateDepGraph | undefined} previous
   */
  select(changed, previous) {
    const write = new Set(changed);
    if (previous) {
      for (const path of previous.#readers) write.add(path);
    }
    for (const key of write) {
      if (previous) previous.#links.addConsumers(key, write);
      this.#links.addConsumers(key, write);
    }
    return write;
  }
}
