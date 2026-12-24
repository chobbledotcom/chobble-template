import { getIncludedCollectionNames } from "#engine/data/collection-names.js";
import { pathParts } from "#engine/data/data-path.js";
import { BuildError } from "#engine/errors.js";
import { paginationOf } from "#engine/pagination.js";
import { DependencyMap } from "#engine/util/dependency-map.js";
import { createReadProxy } from "#engine/util/read-proxy.js";

/**
 * Dependency graph for template evaluation order and incremental invalidation.
 * Template keys match the ./paths used by discovery and watch events.
 * Rebuilt from the current data cascade so leaving a tag drops stale edges.
 * Dynamic collection reads (includes, computed fields, layouts) stay out of
 * pagination ordering so a page can list its own tag.
 * Custom collections can depend on any member, so select() refreshes their
 * readers and downstream paginators, including consumers of tags a page left.
 *
 * @typedef {import("#engine/template-map.js").TemplateEntry} TemplateEntry
 */

const PREFIX = "collection:";
const ALL = `${PREFIX}all`;
const BASIC = "basic";
const CONFIGURED = "configured";

/** @type {() => Set<string>} */
const createSeenSet = () => new Set();

/** @param {unknown} key */
function paginationSource(key) {
  if (typeof key !== "string") return;
  const [root, name] = pathParts(key);
  if (root === "collections") return name;
}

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
   * @param {string} key
   * @param {Set<string>} seen
   * @param {Map<string, TemplateEntry>} entries
   * @returns {Generator<string | TemplateEntry>}
   */
  *#walkFrom(key, seen, entries) {
    if (seen.has(key)) return;
    seen.add(key);
    const node = this.#links.get(key);
    if (!node) return;
    for (const input of node.inputs) {
      yield* this.#walkFrom(input, seen, entries);
    }
    if (key === BASIC || key === CONFIGURED) return;
    const value = key.startsWith(PREFIX)
      ? key.slice(PREFIX.length)
      : entries.get(key);
    if (value !== undefined) yield value;
  }

  /**
   * Start at final consumers, then cover any rootless cycles, finishing each
   * input before its consumer in registration order.
   * @param {Map<string, TemplateEntry>} entries
   * @returns {Generator<string | TemplateEntry>}
   */
  *order(entries) {
    const seen = createSeenSet();
    for (const rootsOnly of [true, false]) {
      for (const [start, node] of this.#links) {
        if (rootsOnly && node.consumers.size) continue;
        yield* this.#walkFrom(start, seen, entries);
      }
    }
  }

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
        return Reflect.get(target, key);
      },
      onRead: record,
      onOwnKeys: () => {
        this.#readers.add(inputPath);
      },
    });
  }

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
