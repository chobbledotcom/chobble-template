import { isPlainObject } from "./Merge.js";

// Liquid wraps errors thrown during property lookup, preserving the original.
export class PendingRead extends Error {
	constructor(dependency) {
		super("Pending computed data");
		this.dependency = dependency;
	}
}

// A field can return a branch without reading its children, even inside a
// new object or array. A later write replaces that branch, so don't publish
// the old reference. Inspect data properties only, never collection getters.
function checkResult(value, views, seen) {
	if (!value || typeof value !== "object") return;
	const dependencies = views.get(value);
	if (dependencies) throw new PendingRead(dependencies);
	if (!Array.isArray(value) && !isPlainObject(value)) return;
	if (seen.has(value)) return;
	seen.add(value);
	for (const key of Object.keys(value)) {
		checkResult(Object.getOwnPropertyDescriptor(value, key).value, views, seen);
	}
}

export async function evaluateField(field, data, pending, root, current, collectionsReady) {
	const unfinished = (key) => key !== current && pending.has(key);
	let views;

	// Only proxy branches with unfinished children. Reading page.fileSlug
	// must not wait for page.url when computing a permalink.
	function observe(target, node) {
		const hasPendingDescendant = (descendants) => {
			if (!descendants) return false;
			for (const key of descendants) if (unfinished(key)) return true;
			return false;
		};
		const lookup = (key) => {
			if (node === root && key === "collections" && !collectionsReady) {
				throw new PendingRead("collections");
			}
			const child = node.children?.get(key);
			if (!child) return;
			if (unfinished(child.field)) throw new PendingRead(child.field);
			if (hasPendingDescendant(child.descendants)) return child;
		};
		// Liquid checks scope membership before reading a value.
		const checkPresence = (key) => {
			const child = lookup(key);
			if (child && !Object.hasOwn(target, key)) throw new PendingRead(child.descendants);
		};
		return new Proxy(target, {
			get(target, key) {
				// Array methods snapshot length before visiting indices. Wait only
				// for missing indices that can extend it, not edits within bounds.
				if (key === "length" && Array.isArray(target) && node.children) {
					for (const part of node.children.keys()) {
						const index = Number(part);
						if (Number.isInteger(index) && index >= target.length && index < 0xffffffff && String(index) === part) {
							checkPresence(part);
						}
					}
				}
				const child = lookup(key);
				const value = target[key];
				if (!child) return value;
				if (value == null || typeof value !== "object") throw new PendingRead(child.descendants);
				const view = observe(value, child);
				(views ??= new WeakMap()).set(view, child.descendants);
				return view;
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
				if (hasPendingDescendant(node.descendants)) throw new PendingRead(node.descendants);
				return Reflect.ownKeys(target);
			},
		});
	}
	const result = await field(observe(data, root));
	if (views && result && typeof result === "object") checkResult(result, views, new WeakSet());
	return result;
}
