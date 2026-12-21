import { DepGraph } from "dependency-graph";
import TemplateData from "../Data/TemplateData.js";
import { pathParts } from "../Data/DataPath.js";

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
export class TemplateDepGraph extends DepGraph {
	#readers = new Set();

	constructor(entries, collections) {
		super({ circular: true });
		this.link(ALL, CONFIGURED);
		this.link(CONFIGURED, BASIC);
		for (const { inputPath, data } of entries) {
			const source = paginationSource(data.pagination?.data);
			const custom = source && source !== "all" && Object.hasOwn(collections, source);
			if (!source) {
				this.link(BASIC, inputPath);
			} else {
				// A callback can query any tag, not just the one sharing its name.
				if (custom) {
					this.link(inputPath, BASIC);
					this.link(CONFIGURED, inputPath);
				}
				this.link(inputPath, PREFIX + source);
			}

			for (const name of TemplateData.getIncludedCollectionNames(data)) {
				if (source === name) {
					// collections.all is snapshotted before its own paginators run.
					if (name === "all") continue;
					throw new Error(`Pagination in ${inputPath} both consumes and publishes ${data.pagination.data}`);
				}
				const tag = PREFIX + name;
				if (source !== "all" && tag !== ALL && !Object.hasOwn(collections, name)) {
					this.link(custom ? CONFIGURED : BASIC, tag);
				}
				this.link(tag, inputPath);
			}
		}
		for (const name of Object.keys(collections)) {
			if (name !== "all") this.link(CONFIGURED, PREFIX + name);
		}
	}

	link(from, to) {
		this.addNode(from);
		this.addNode(to);
		this.addDependency(from, to);
	}

	*order(entries) {
		for (const key of this.overallOrder()) {
			if (key === BASIC || key === CONFIGURED) continue;
			yield key.startsWith(PREFIX) ? key.slice(PREFIX.length) : entries.get(key);
		}
	}

	// Includes, computed fields and layouts can choose a collection dynamically.
	// Keep those reads out of pagination ordering: a page can list its own tag.
	observeCollections({ inputPath, data }, collections) {
		const source = paginationSource(data.pagination?.data);
		const record = (key) => {
			if (typeof key === "string" && key !== source) this.#readers.add(inputPath);
		};
		return new Proxy(collections, {
			get(target, key) {
				record(key);
				return target[key];
			},
			has(target, key) {
				record(key);
				return Reflect.has(target, key);
			},
			getOwnPropertyDescriptor(target, key) {
				record(key);
				return Reflect.getOwnPropertyDescriptor(target, key);
			},
			ownKeys: (target) => {
				this.#readers.add(inputPath);
				return Reflect.ownKeys(target);
			},
		});
	}

	// Custom collections can depend on any member. Refresh their readers and
	// downstream paginators, including consumers of tags a changed page left.
	select(changed, previous) {
		const write = new Set(changed);
		for (const path of previous.#readers) write.add(path);
		// Set iteration visits new additions once, even when every layout
		// reads the same navigation collection.
		const graphs = [previous, this];
		for (const key of write) {
			for (const graph of graphs) {
				if (!graph.hasNode(key)) continue;
				for (const consumer of graph.directDependantsOf(key)) write.add(consumer);
			}
		}
		return write;
	}
}
