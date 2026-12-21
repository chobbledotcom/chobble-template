import { DepGraph } from "dependency-graph";
import { dependencyProbe } from "./ComputedDataProxy.js";
import { setPageData } from "./DataPath.js";

export default class ComputedData {
	#fields = new Map();

	// Liquid and permalink fields supply their dependencies directly. Only
	// authored JS functions need to run against the dependency-tracking proxy.
	add(key, value, dependencies) {
		this.#fields.set(key, { value, dependencies });
	}

	async #apply(data, key) {
		const { value } = this.#fields.get(key);
		if (value !== undefined) {
			setPageData(data, key, typeof value === "function" ? await value(data) : value);
		}
	}

	// A single computed field can produce a whole object or array. Prefer an
	// exact field, then walk outwards from e.g. cards[0].title to cards.
	#producer(ref) {
		while (!this.#fields.has(ref)) {
			const end = Math.max(ref.lastIndexOf("."), ref.lastIndexOf("["));
			if (end < 0) return;
			ref = ref.slice(0, end);
		}
		return ref;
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
				if (ref.startsWith("collections.")) {
					deferred.add(key);
					continue;
				}
				const producer = this.#producer(ref);
				if (producer === undefined || producer === key) continue;
				graph.addNode(producer);
				graph.addDependency(key, producer);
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
