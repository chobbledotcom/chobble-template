import { posix as path } from "node:path";

export function reloadEvent(prefix, { directories, stylesheet }, files, copies) {
	let sass = false;
	for (const file of files) {
		if (stylesheet && file.endsWith(".scss")) sass = true;
		else if (!file.endsWith(".css") || file.startsWith(directories.includes)) {
			return { type: "eleventy.reload" };
		}
	}

	const stylesheets = sass ? [path.join(prefix, stylesheet.url)] : [];
	for (const [destination, source] of copies) {
		if (files.includes(source)) {
			stylesheets.push(path.join(prefix, path.relative(directories.output, destination)));
		}
	}
	return { type: "eleventy.reload", subtype: "css", build: { stylesheets } };
}
