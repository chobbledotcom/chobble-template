import { DepGraph } from "dependency-graph";
import { dependencyProbe } from "./ComputedDataProxy.js";
import { setData } from "./DataPath.js";

export default class ComputedData {
	#fields = new Map();

	constructor(config) {
		this.config = config;
	}

	// Liquid and permalink fields supply their dependencies directly. Only
	// authored JS functions need to run against the dependency-tracking proxy.
	add(key, value, dependencies) {
		if (typeof value === "function" && dependencies === undefined) {
			value = value.bind({ ...this.config?.javascriptFunctions });
		}
		this.#fields.set(key, { value, dependencies });
	}

	async #apply(data, key) {
		const { value } = this.#fields.get(key);
		if (value !== undefined) {
			setData(data, key, typeof value === "function" ? await value(data) : value);
		}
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
				} else if (ref !== key && this.#fields.has(ref)) {
					graph.addNode(ref);
					graph.addDependency(key, ref);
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
