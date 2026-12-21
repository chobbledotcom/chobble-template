import { causes } from "../Errors.js";
import { computedInput, PendingRead } from "./ComputedDataProxy.js";
import { setPageData } from "./DataPath.js";

function parentPath(path) {
	const end = Math.max(path.lastIndexOf("."), path.lastIndexOf("["));
	if (end > 0) return path.slice(0, end);
}

export default class ComputedData {
	#fields = new Map();
	#descendants = new Map();

	add(key, value) {
		this.#fields.set(key, value);
		// Whole-object reads such as `seo | json` need all computed leaves.
		for (let parent = parentPath(key); parent; parent = parentPath(parent)) {
			if (!this.#descendants.has(parent)) this.#descendants.set(parent, []);
			this.#descendants.get(parent).push(key);
		}
	}

	async setupData(data) {
		const pending = new Set(this.#fields.keys());
		const blocked = new Map();

		// Both JS and Liquid read the real page. Only retry interrupted fields,
		// including reads through filters, dynamic keys and nested includes.
		const run = async (collectionsReady) => {
			while (pending.size) {
				const before = pending.size;
				for (const key of pending) {
					const dependency = blocked.get(key);
					if (pending.has(dependency) || (!collectionsReady && dependency === "collections")) continue;
					const field = this.#fields.get(key);
					try {
						if (typeof field === "function") {
							const input = computedInput(data, pending, this.#descendants, key, collectionsReady);
							setPageData(data, key, await field(input));
						} else if (field !== undefined) {
							setPageData(data, key, field);
						}
						pending.delete(key);
						blocked.delete(key);
					} catch (error) {
						const read = causes(error).find((cause) => cause instanceof PendingRead);
						if (!read) throw error;
						blocked.set(key, read.path);
					}
				}
				if (before !== pending.size) continue;
				if (!collectionsReady && blocked.values().some((path) => path === "collections")) {
					return () => run(true);
				}
				const chain = new Set();
				let key = pending.values().next().value;
				while (!chain.has(key)) {
					chain.add(key);
					const path = blocked.get(key);
					key = pending.has(path) ? path : this.#descendants.get(path).find((child) => child !== key && pending.has(child));
				}
				throw new Error(`Circular computed data dependency: ${[...chain, key].join(" -> ")}`);
			}
		};
		return run(false);
	}
}
