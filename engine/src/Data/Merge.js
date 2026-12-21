// Adapted from @11ty/eleventy-utils 2.0.7, Merge.js and IsPlainObject.js (MIT, engine/LICENSE).
const override = "override:";

/** @param {unknown} value @returns {value is Record<string, unknown>} */
export function isPlainObject(value) {
	if (value === null || typeof value !== "object") return false;
	const prototype = Object.getPrototypeOf(value);
	return prototype === null || prototype === Object.prototype;
}

/** @param {any} target @param {unknown} source @param {boolean} applyOverrides @returns {any} */
function mergeValue(target, source, applyOverrides) {
	if (Array.isArray(target) && Array.isArray(source)) return target.concat(source);
	// Preserve the cascade's object branches unless explicitly overridden.
	if (!isPlainObject(source)) return isPlainObject(target) ? target : source;
	if (!target) {
		// Share immutable metadata, but isolate each page's mutable object tree.
		if (Object.isFrozen(source)) return source;
		target = {};
	} else if (!isPlainObject(target)) {
		return source;
	}

	for (const key of Object.keys(source)) {
		const replace = applyOverrides && key.startsWith(override);
		const name = replace ? key.slice(override.length) : key;
		if (name === "__proto__") throw new Error(`Reserved data key: ${name}`);
		const current = !replace && Object.hasOwn(target, name) ? target[name] : undefined;
		target[name] = mergeValue(current, source[key], applyOverrides);
	}
	return target;
}

// Repeated addGlobalData calls combine definitions before the cascade sees
// them. Keep override: keys intact until the definitions meet file data.
/** @param {object} target @param {object} source */
export function mergeDefinitions(target, source) {
	return mergeValue(target, source, false);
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
		if (source) target = mergeValue(target, source, true);
	}
	return target;
}
