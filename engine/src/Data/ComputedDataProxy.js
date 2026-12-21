// Liquid wraps errors thrown during property lookup, preserving the original.
export class PendingRead extends Error {
	constructor(path) {
		super(path);
		this.path = path;
	}
}

export function computedInput(data, pending, descendants, current, collectionsReady) {
	const unfinished = (path) => path !== current && pending.has(path);
	const check = (path) => {
		if (unfinished(path) || (path === "collections" && !collectionsReady)) throw new PendingRead(path);
	};

	// Only wrap branches with outstanding computed children. In particular,
	// reading page.fileSlug must not wait for page.url to resolve a permalink.
	function observe(target, prefix) {
		const pathFor = (key) => Array.isArray(target) ? `${prefix}[${key}]` : prefix ? `${prefix}.${key}` : key;
		// Liquid checks scope membership and own properties before getting a
		// value. A missing branch may still be created by a pending descendant.
		const checkPresence = (key) => {
			if (typeof key !== "string") return;
			const path = pathFor(key);
			check(path);
			if (!Object.hasOwn(target, key) && descendants.get(path)?.some(unfinished)) throw new PendingRead(path);
		};
		return new Proxy(target, {
			get(target, key) {
				if (typeof key !== "string") return target[key];
				const path = pathFor(key);
				check(path);
				const value = target[key];
				if (!descendants.get(path)?.some(unfinished)) return value;
				if (value == null || typeof value !== "object") throw new PendingRead(path);
				return observe(value, path);
			},
			has(target, key) {
				checkPresence(key);
				return Reflect.has(target, key);
			},
			getOwnPropertyDescriptor(target, key) {
				checkPresence(key);
				return Reflect.getOwnPropertyDescriptor(target, key);
			},
			ownKeys(target) {
				if (prefix && descendants.get(prefix).some(unfinished)) throw new PendingRead(prefix);
				return Reflect.ownKeys(target);
			},
		});
	}
	return observe(data, "");
}
