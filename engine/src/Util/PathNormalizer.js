import { isAbsolute, relative, sep } from "node:path";

export const normalizeSeparators = (file) => sep === "/" ? file : file.replaceAll(sep, "/");

// Discovery, layout lookup, imports and watch events share these cache keys.
// Preserve parent and absolute paths; only project-local files take a ./ prefix.
export function fileKey(file) {
	const key = normalizeSeparators(file);
	if (key === "." || key === "..") return `${key}/`;
	return key.startsWith("./") || key.startsWith("../") || isAbsolute(key) ? key : `./${key}`;
}

export const stripDotSlash = (file) => file.startsWith("./") ? file.slice(2) : file;

export function dirContains(parent, child) {
	const rel = relative(parent, child);
	return rel !== ".." && !rel.startsWith(`..${sep}`) && !isAbsolute(rel);
}
