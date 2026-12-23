// File names arrive as literal segments. Authored paths also allow dotted
// names, numeric indices and quoted keys such as collections['news.uk'].
/** @param {string} key */
export function pathParts(key) {
	if (!key.includes("[")) return key.split(".");
	const parts = [];
	const segment = /(?:^|\.)([^.\[\]]+)|\[(?:"((?:[^"\\]|\\.)*)"|'((?:[^'\\]|\\.)*)'|([^\[\]'"]+))\]/y;
	while (segment.lastIndex < key.length) {
		const match = segment.exec(key);
		if (!match) throw new Error(`Invalid data path: ${key}`);
		parts.push(match[1] ?? match[4] ?? (match[2] ?? match[3]).replace(/\\(.)/g, "$1"));
	}
	return parts;
}

/** @param {unknown} data @param {string | string[]} key */
export function isDirect(data, key) {
	return !Array.isArray(key) && (!/[.\[]/.test(key) || (data != null && typeof data === "object" && Object.hasOwn(data, key)));
}

/** @param {unknown} data @param {string | string[]} key @returns {string[]} */
export function dataPath(data, key) {
	if (Array.isArray(key)) return key;
	return isDirect(data, key) ? [key] : pathParts(key);
}

/** @param {Record<string, any>} data @param {string | string[]} key */
export function getData(data, key) {
	for (const part of dataPath(data, key)) {
		if (data == null) return;
		data = data[part];
	}
	return data;
}

/** @param {string} key */
function checkKey(key) {
	if (key === "__proto__" || key === "constructor" || key === "prototype") {
		throw new Error(`Reserved data key: ${key}`);
	}
}

// The cascade shares arrays between inputs, and pagination shares object
// branches too. Only copy ancestors of writes. The page object itself is
// private and must stay live for URL getters after collection indexing.
/** @param {Record<string, any>} data @param {string | string[]} key @param {unknown} value */
export function setPageData(data, key, value) {
	setData(data, key, value, true);
}

/** @param {Record<string, any>} data @param {string | string[]} key @param {unknown} value */
export function setData(data, key, value, isolate = false) {
	const parts = dataPath(data, key);
	for (const part of parts) checkKey(part);
	for (let i = 0; i < parts.length - 1; i++) {
		const part = parts[i];
		let child = Object.hasOwn(data, part) ? data[part] : undefined;
		if (child === null || typeof child !== "object") {
			child = /^(0|[1-9]\d*)$/.test(parts[i + 1]) ? [] : {};
			data[part] = child;
		} else if (isolate && (i !== 0 || part !== "page")) {
			child = Array.isArray(child) ? child.slice() : { ...child };
			data[part] = child;
		}
		data = child;
	}
	data[parts[parts.length - 1]] = value;
}
