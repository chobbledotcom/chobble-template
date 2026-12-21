// File names arrive as literal segments. Authored paths also allow dotted
// names, numeric indices and quoted keys such as collections['news.uk'].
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

function isDirect(data, key) {
	return !Array.isArray(key) && (!/[.\[]/.test(key) || Object.hasOwn(data, key));
}

export function getData(data, key) {
	if (isDirect(data, key)) return data[key];
	for (const part of Array.isArray(key) ? key : pathParts(key)) {
		if (data == null) return;
		data = data[part];
	}
	return data;
}

function checkKey(key) {
	if (key === "__proto__" || key === "constructor" || key === "prototype") {
		throw new Error(`Reserved data key: ${key}`);
	}
}

export function setData(data, key, value) {
	if (isDirect(data, key)) {
		checkKey(key);
		data[key] = value;
		return;
	}
	const parts = Array.isArray(key) ? key : pathParts(key);
	for (const part of parts) checkKey(part);
	for (let i = 0; i < parts.length - 1; i++) {
		const part = parts[i];
		let child = Object.hasOwn(data, part) ? data[part] : undefined;
		if (child === null || typeof child !== "object") {
			child = /^(0|[1-9]\d*)$/.test(parts[i + 1]) ? [] : {};
			data[part] = child;
		}
		data = child;
	}
	data[parts.at(-1)] = value;
}
