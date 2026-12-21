// Liquid wraps errors thrown during property lookup, preserving the original.
export class PendingRead extends Error {
	constructor(dependency) {
		super("Pending computed data");
		this.dependency = dependency;
	}
}

export function computedInput(data, pending, root, current, collectionsReady) {
	const unfinished = (key) => key !== current && pending.has(key);

	// Only proxy branches with unfinished children. Reading page.fileSlug
	// must not wait for page.url when computing a permalink.
	function observe(target, node) {
		const lookup = (key) => {
			if (node === root && (unfinished(key) || (key === "collections" && !collectionsReady))) {
				throw new PendingRead(key);
			}
			const child = node.children.get(key);
			if (!child) return;
			if (unfinished(child.field)) throw new PendingRead(child.field);
			if (child.descendants?.some(unfinished)) return child;
		};
		// Liquid checks scope membership before reading a value.
		const checkPresence = (key) => {
			const child = lookup(key);
			if (child && !Object.hasOwn(target, key)) throw new PendingRead(child.descendants);
		};
		return new Proxy(target, {
			get(target, key) {
				const child = lookup(key);
				const value = target[key];
				if (!child) return value;
				if (value == null || typeof value !== "object") throw new PendingRead(child.descendants);
				return observe(value, child);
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
				if (node.descendants?.some(unfinished)) throw new PendingRead(node.descendants);
				return Reflect.ownKeys(target);
			},
		});
	}
	return observe(data, root);
}
