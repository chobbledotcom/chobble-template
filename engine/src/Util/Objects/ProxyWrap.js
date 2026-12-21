import { isPlainObject } from "../../Data/Merge.js";

const ProxySymbol = Symbol.for("11ty.ProxySymbol");

function wrapObject(target, fallback) {
	if (Object.isFrozen(target)) {
		return target;
	}

	return new Proxy(target, {
		getOwnPropertyDescriptor(target, prop) {
			let ret;

			if (Reflect.has(target, prop)) {
				ret = Reflect.getOwnPropertyDescriptor(target, prop);
			} else if (Reflect.has(fallback, prop)) {
				ret = Reflect.getOwnPropertyDescriptor(fallback, prop);
			}

			return ret;
		},
		has(target, prop) {
			if (Reflect.has(target, prop)) {
				return true;
			}

			return Reflect.has(fallback, prop);
		},
		ownKeys(target) {
			let s = new Set();
			// The fallback keys need to come first to preserve proper key order
			// https://github.com/11ty/eleventy/issues/3849
			if (isPlainObject(fallback)) {
				for (let k of Reflect.ownKeys(fallback)) {
					s.add(k);
				}
			}
			for (let k of Reflect.ownKeys(target)) {
				if (!s.has(k)) {
					s.add(k);
				}
			}
			return Array.from(s);
		},
		get(target, prop) {
			if (prop === ProxySymbol) {
				return true;
			}

			let value = Reflect.get(target, prop);

			if (Reflect.has(target, prop)) {
				// Careful: swapped from node:util/types->isProxy test here
				if (Reflect.get(target, ProxySymbol)) {
					return value;
				}

				if (isPlainObject(value) && Reflect.has(fallback, prop)) {
					if (Object.isFrozen(value)) {
						return value;
					}

					return wrapObject(value, Reflect.get(fallback, prop));
				}

				return value;
			}

			// Does not exist in primary
			if (
				(typeof fallback === "object" || typeof fallback === "function") &&
				Reflect.has(fallback, prop)
			) {
				// fallback has prop
				let fallbackValue = Reflect.get(fallback, prop);

				if (isPlainObject(fallbackValue)) {
					if (Object.isFrozen(fallbackValue)) {
						return fallbackValue;
					}

					// set empty object on primary
					let emptyObject = {};
					Reflect.set(target, prop, emptyObject);

					return wrapObject(emptyObject, fallbackValue);
				}

				return fallbackValue;
			}

			return value;
		},
	});
}

function ProxyWrap(target, fallback) {
	if (!isPlainObject(target) || !isPlainObject(fallback)) {
		throw new Error("ProxyWrap expects objects for both the target and fallback");
	}

	return wrapObject(target, fallback);
}

export { ProxyWrap };
