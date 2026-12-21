import { fileKey, stripDotSlash } from "./PathNormalizer.js";
import picomatch from "picomatch";
import { glob } from "tinyglobby";

// tinyglobby resolves parent paths itself. Keep its project-relative names
// until the boundary where the engine expects a leading ./ on each file.
export async function findFiles(pattern, ignore) {
	const paths = await glob(pattern, { ignore, dot: true, caseSensitiveMatch: false, expandDirectories: false });
	return paths.map(fileKey);
}

export function compileGlobs(patterns) {
	const match = picomatch(patterns.map(stripDotSlash), {
		dot: true,
		nocase: true,
		posix: true,
	});
	return (file) => match(stripDotSlash(file));
}
