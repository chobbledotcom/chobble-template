import { DepGraph } from "dependency-graph";
import { dependencyProbe } from "./ComputedDataProxy.js";
import { setPageData } from "./DataPath.js";

function parentPath(path) {
	const end = Math.max(path.lastIndexOf("."), path.lastIndexOf("["));
	if (end > 0) return path.slice(0, end);
}

export default class ComputedData {
	#fields = new Map();
	#descendants = new Map();

	// Liquid and permalink fields supply their dependencies directly. Only
	// authored JS functions need to run against the dependency-tracking proxy.
	add(key, value, dependencies) {
		this.#fields.set(key, { value, dependencies });
		// A filter can consume a whole object, e.g. `seo | json`, rather
		// than naming each computed leaf individually.
		for (let parent = parentPath(key); parent; parent = parentPath(parent)) {
			if (!this.#descendants.has(parent)) this.#descendants.set(parent, []);
			this.#descendants.get(parent).push(key);
		}
	}

	async #apply(data, key) {
		const { value } = this.#fields.get(key);
		if (value !== undefined) {
			setPageData(data, key, typeof value === "function" ? await value(data) : value);
		}
	}

	// A single computed field can produce a whole object or array. Prefer an
	// exact field, then walk outwards from e.g. cards[0].title to cards.
	*#producers(ref) {
		const children = this.#descendants.get(ref);
		if (children) yield* children;
		while (ref && !this.#fields.has(ref)) ref = parentPath(ref);
		if (ref) yield ref;
	}

	async setupData(data) {
		const graph = new DepGraph();
		const deferred = new Set();
		let probe;
		for (const [key, { value, dependencies }] of this.#fields) {
			graph.addNode(key);
			if (typeof value !== "function") continue;
			if (dependencies === undefined) probe ??= dependencyProbe(data, this.#fields);
			const refs = dependencies ?? await probe(value);
			for (const ref of refs) {
				if (ref === "collections" || ref.startsWith("collections.")) {
					deferred.add(key);
					continue;
				}
				for (const producer of this.#producers(ref)) {
					if (producer === key) continue;
					graph.addNode(producer);
					graph.addDependency(key, producer);
				}
			}
		}

		// Dependencies come first, so postponement propagates to every consumer
		// without walking the transitive graph again for each computed field.
		const pending = [];
		for (const key of graph.overallOrder()) {
			if (deferred.has(key) || graph.directDependenciesOf(key).some((ref) => deferred.has(ref))) {
				deferred.add(key);
				pending.push(key);
			} else {
				await this.#apply(data, key);
			}
		}
		if (pending.length) {
			return async () => {
				for (const key of pending) await this.#apply(data, key);
			};
		}
	}
}
