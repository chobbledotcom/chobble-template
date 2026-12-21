import { causes } from "../Errors.js";
import { evaluateField, PendingRead } from "./ComputedDataProxy.js";
import { isDirect, pathParts, setPageData } from "./DataPath.js";

// Match the writer's literal keys and path segments. A proxy sees "0" for
// both cards[0] and cards.0, and "a.b" as one property for labels['a.b'].
function indexFields(data, keys) {
	const root = { children: new Map() };
	for (const key of keys) {
		if (isDirect(data, key)) continue;
		let node = root;
		for (const part of pathParts(key)) {
			if (node !== root) (node.descendants ??= []).push(key);
			const children = node.children ??= new Map();
			if (!children.has(part)) children.set(part, {});
			node = children.get(part);
		}
		node.field = key;
	}
	return root;
}

export default class ComputedData {
	#fields = new Map();

	add(key, value) {
		this.#fields.set(key, value);
	}

	async setupData(data) {
		const pending = new Set(this.#fields.keys());
		const paths = indexFields(data, pending);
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
							const result = await evaluateField(field, data, pending, paths, key, collectionsReady);
							setPageData(data, key, result);
						} else if (field !== undefined) {
							setPageData(data, key, field);
						}
						pending.delete(key);
						blocked.delete(key);
					} catch (error) {
						const read = causes(error).find((cause) => cause instanceof PendingRead);
						if (!read) throw error;
						blocked.set(key, read.dependency);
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
					const dependency = blocked.get(key);
					key = Array.isArray(dependency)
						? dependency.find((child) => child !== key && pending.has(child))
						: dependency;
				}
				throw new Error(`Circular computed data dependency: ${[...chain, key].join(" -> ")}`);
			}
		};
		return run(false);
	}
}
