// Adapted from @11ty/eleventy-utils 2.0.7, Merge.js and IsPlainObject.js (MIT, engine/LICENSE).
const override = "override:";

/** @param {unknown} value @returns {value is Record<string, unknown>} */
export function isPlainObject(value) {
	if (value === null || typeof value !== "object") return false;
	const prototype = Object.getPrototypeOf(value);
	return prototype === null || prototype === Object.prototype;
}

/** @param {any} target @param {unknown} source @returns {any} */
function mergeValue(target, source) {
	if (Array.isArray(target) && Array.isArray(source)) return target.concat(source);
	// Preserve the cascade's object branches unless explicitly overridden.
	if (!isPlainObject(source)) return isPlainObject(target) ? target : source;
	// Later layers write into this branch, never into the source object.
	if (!isPlainObject(target)) target = {};

	for (const key of Object.keys(source)) {
		const replace = key.startsWith(override);
		const name = replace ? key.slice(override.length) : key;
		if (name === "__proto__") throw new Error(`Reserved data key: ${name}`);
		const current = !replace && Object.hasOwn(target, name) ? target[name] : undefined;
		target[name] = mergeValue(current, source[key]);
	}
	return target;
}

/** @param {Record<string, unknown>} target @param {...object} sources */
export function mergeData(target, ...sources) {
	// JSON defaults can be the initial target rather than one of the sources.
	if (isPlainObject(target)) {
		for (const key in target) {
			if (!key.startsWith(override)) continue;
			const name = key.slice(override.length);
			if (name === "__proto__") throw new Error(`Reserved data key: ${name}`);
			target[name] = target[key];
			delete target[key];
		}
	}
	for (const source of sources) {
		if (source) target = mergeValue(target, source);
	}
	return target;
}
