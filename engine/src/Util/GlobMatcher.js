import { TemplatePath } from "@11ty/eleventy-utils";
import picomatch from "picomatch";
import { glob } from "tinyglobby";

// tinyglobby resolves parent paths itself. Keep its project-relative names
// until the boundary where the engine expects a leading ./ on each file.
export async function findFiles(pattern, ignore) {
	const paths = await glob(pattern, { ignore, dot: true, caseSensitiveMatch: false, expandDirectories: false });
	return paths.map(TemplatePath.addLeadingDotSlash);
}

export function compileGlobs(patterns) {
	const match = picomatch(patterns.map(TemplatePath.stripLeadingDotSlash), {
		dot: true,
		nocase: true,
		posix: true,
	});
	return (file) => match(TemplatePath.stripLeadingDotSlash(file));
}
