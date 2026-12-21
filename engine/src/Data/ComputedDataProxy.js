import { isPlainObject } from "@11ty/eleventy-utils";
import { getData, setData } from "./DataPath.js";

// Probe authored functions before the graph is sorted. Collections aren't
// populated yet, but the functions must still be able to call array methods.
function track(data, refs, prefix = "") {
	const array = Array.isArray(data);
	if (!array && !isPlainObject(data)) {
		refs.add(prefix);
		return data;
	}

	return new Proxy(array ? new Array(data.length) : {}, {
		get(target, key) {
			if (typeof key !== "string") return target[key];
			if (array && (Object.hasOwn(Array.prototype, key) || key === "then")) {
				refs.add(prefix);
				return target[key];
			}
			if (!prefix && key === "collections") {
				return new Proxy({}, {
					get(_, name) {
						if (typeof name !== "string") return;
						refs.add(`collections.${name}`);
						return [];
					},
				});
			}
			const path = array ? `${prefix}[${key}]` : prefix ? `${prefix}.${key}` : key;
			return track(data[key], refs, path);
		},
	});
}

export function dependencyProbe(data, fields) {
	// Seed unresolved values once per page, not once per computed field.
	for (const key of fields.keys()) {
		if (getData(data, key) === undefined) setData(data, key, "");
	}
	return async (fn) => {
		const refs = new Set();
		await fn(track(data, refs));
		return refs;
	};
}
