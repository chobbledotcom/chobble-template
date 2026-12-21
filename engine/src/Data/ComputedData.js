import { computedInput, PendingRead } from "./ComputedDataProxy.js";
import { setPageData } from "./DataPath.js";

function parentPath(path) {
	const end = Math.max(path.lastIndexOf("."), path.lastIndexOf("["));
	if (end > 0) return path.slice(0, end);
}

export default class ComputedData {
	#fields = new Map();
	#descendants = new Map();

	add(key, value, dependencies) {
		this.#fields.set(key, { value, dependencies });
		// Whole-object reads such as `seo | json` need all computed leaves.
		for (let parent = parentPath(key); parent; parent = parentPath(parent)) {
			if (!this.#descendants.has(parent)) this.#descendants.set(parent, []);
			this.#descendants.get(parent).push(key);
		}
	}

	*#producers(ref) {
		const children = this.#descendants.get(ref);
		if (children) yield* children;
		// A single function can also produce an entire object or array.
		while (ref && !this.#fields.has(ref)) ref = parentPath(ref);
		if (ref) yield ref;
	}

	async setupData(data) {
		const pending = new Set(this.#fields.keys());
		const active = new Set();
		const deferred = new Set();
		let collectionsReady = false;

		const requirePath = async (ref, reader) => {
			if (ref === "collections" || ref.startsWith("collections.")) return collectionsReady;
			for (const key of this.#producers(ref)) {
				// A field can read its authored value before replacing it.
				if (key !== reader && pending.has(key) && !await resolve(key)) return false;
			}
			return true;
		};

		const apply = async (key) => {
			const { value, dependencies } = this.#fields.get(key);
			if (dependencies) {
				for (const ref of dependencies) if (!await requirePath(ref, key)) return false;
			}
			if (typeof value !== "function") {
				if (value !== undefined) setPageData(data, key, value);
				return true;
			}
			// Liquid and permalink dependencies are explicit. JS discovers them
			// on access, so only restart a callback interrupted by a pending read.
			while (true) {
				try {
					const input = dependencies ? data : computedInput(data, pending, this.#descendants, key, collectionsReady);
					setPageData(data, key, await value(input));
					return true;
				} catch (error) {
					if (!(error instanceof PendingRead)) throw error;
					if (!await requirePath(error.path, key)) return false;
				}
			}
		};

		const resolve = async (key) => {
			if (deferred.has(key)) return false;
			if (active.has(key)) throw new Error(`Circular computed data dependency: ${[...active, key].join(" -> ")}`);
			active.add(key);
			const complete = await apply(key);
			active.delete(key);
			if (complete) pending.delete(key);
			else deferred.add(key);
			return complete;
		};

		for (const key of pending) await resolve(key);
		if (pending.size) {
			return async () => {
				collectionsReady = true;
				deferred.clear();
				for (const key of pending) await resolve(key);
			};
		}
	}
}
