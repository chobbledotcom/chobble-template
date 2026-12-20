import { DepGraph } from "dependency-graph";
import TemplateData from "../Data/TemplateData.js";

// Template keys are the same ./paths used by discovery and watch events.
const PREFIX = "collection:";
const ALL = `${PREFIX}all`;
const BASIC = "basic";
const CONFIGURED = "configured";

function paginationSource(key) {
	if (typeof key !== "string") return;
	if (key.startsWith("collections.")) return key.slice("collections.".length);
	return /^collections\[(['"])(.+)\1\]$/.exec(key)?.[2];
}

// Rebuild from the current data cascade. Keeping old publication edges would
// cause a page that left a tag to keep invalidating its former consumers.
export class TemplateDepGraph extends DepGraph {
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

	// The old graph finds consumers losing items; the new graph finds those gaining them.
	select(changed, previous) {
		const write = new Set(changed);
		for (const path of changed) {
			if (previous.hasNode(path)) {
				for (const key of previous.dependantsOf(path)) write.add(key);
			}
			for (const key of this.dependantsOf(path)) write.add(key);
		}
		const content = new Set();
		for (const key of write) {
			if (key === BASIC || key === CONFIGURED || key.startsWith(PREFIX) || !this.hasNode(key)) continue;
			for (const dependency of this.dependenciesOf(key)) content.add(dependency);
		}
		return { write, content };
	}
}
