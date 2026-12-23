import { causes } from "../Errors.js";
import { evaluateField, PendingRead } from "./ComputedDataProxy.js";
import { dataPath, setPageData } from "./DataPath.js";

// Match the writer's literal keys and path segments. A proxy sees "0" for
// both cards[0] and cards.0, and "a.b" as one property for labels['a.b'].
function indexFields(data, keys) {
	const root = { children: new Map() };
	for (const key of keys) {
		let node = root;
		for (const part of dataPath(data, key)) {
			if (node !== root) (node.descendants ??= new Set()).add(key);
			const children = node.children ??= new Map();
			if (!children.has(part)) children.set(part, {});
			node = children.get(part);
		}
		node.field = key;
	}
	return root;
}

const formatKey = (key) => (Array.isArray(key) ? key.join(".") : String(key));

// Each page owns its field map. Consume it in place so a deferred pass keeps
// only the fields that still need a collection or another computed value.
export function resolveComputed(data, pending) {
	const paths = indexFields(data, pending.keys());
	const blocked = new Map();

	// Both JS and Liquid read the real page. Only retry interrupted fields,
	// including reads through filters, dynamic keys and nested includes.
	const run = async (collectionsReady) => {
		while (pending.size) {
			const before = pending.size;
			for (const key of pending.keys()) {
				const dependency = blocked.get(key);
				if (pending.has(dependency) || (!collectionsReady && dependency === "collections")) continue;
				const field = pending.get(key);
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
			let key = pending.keys().next().value;
			while (!chain.has(key)) {
				chain.add(key);
				const dependency = blocked.get(key);
				key = dependency instanceof Set
					? [...dependency].find((child) => child !== key && pending.has(child))
					: dependency;
			}
			throw new Error(`Circular computed data dependency: ${[...chain, key].map(formatKey).join(" -> ")}`);
		}
	};
	return run(false);
}
