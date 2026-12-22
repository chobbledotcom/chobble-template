import { DependencyMap } from "./DependencyMap.js";
import { getIncludedCollectionNames } from "../Data/CollectionNames.js";
import { pathParts } from "../Data/DataPath.js";
import { BuildError } from "../Errors.js";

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

	constructor(entries, collections) {
		const links = this.#links;
		links.link(ALL, CONFIGURED);
		links.link(CONFIGURED, BASIC);
		for (const { inputPath, data } of entries) {
			const source = paginationSource(data.pagination?.data);
			const custom = source && source !== "all" && Object.hasOwn(collections, source);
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
				if (source === name) {
					// collections.all is snapshotted before its own paginators run.
					if (name === "all") continue;
					throw new BuildError(`Pagination in ${inputPath} both consumes and publishes ${data.pagination.data}`);
				}
				const tag = PREFIX + name;
				if (source !== "all" && tag !== ALL && !Object.hasOwn(collections, name)) {
					links.link(custom ? CONFIGURED : BASIC, tag);
				}
				links.link(tag, inputPath);
			}
		}
		for (const name of Object.keys(collections)) {
			if (name !== "all") links.link(CONFIGURED, PREFIX + name);
		}
	}

	*order(entries) {
		const seen = new Set();
		const stack = [];
		const visit = (key) => {
			if (seen.has(key)) return;
			seen.add(key);
			stack.push({ key, inputs: this.#links.get(key).inputs.values() });
		};

		// Start at final consumers, then cover any rootless cycles. Finish each
		// input before its consumer, preserving registration order among siblings.
		for (const rootsOnly of [true, false]) {
			for (const [start, node] of this.#links) {
				if (rootsOnly && node.consumers.size) continue;
				visit(start);
				while (stack.length) {
					const { key, inputs } = stack.at(-1);
					const input = inputs.next();
					if (!input.done) {
						visit(input.value);
						continue;
					}
					stack.pop();
					if (key === BASIC || key === CONFIGURED) continue;
					yield key.startsWith(PREFIX) ? key.slice(PREFIX.length) : entries.get(key);
				}
			}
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
		for (const key of write) {
			previous.#links.addConsumers(key, write);
			this.#links.addConsumers(key, write);
		}
		return write;
	}
}
