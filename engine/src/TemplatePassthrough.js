import { existsSync, statSync } from "node:fs";
import { copyFile, mkdir } from "node:fs/promises";
import { posix as path } from "node:path";
import { BuildError } from "./Errors.js";
import { dirContains, fileKey, normalizeSeparators } from "./Util/PathNormalizer.js";
import picomatch from "picomatch";
import { isDynamicPattern } from "tinyglobby";
import { compileGlobs, findFiles } from "./Util/GlobMatcher.js";

function copyRule(source, target) {
	if (target !== true && typeof target !== "string") {
		throw new BuildError(`Expected an output path for passthrough copy '${source}'.`);
	}
	const input = path.normalize(normalizeSeparators(source));
	const dynamic = isDynamicPattern(input);
	const directory = !dynamic && statSync(input, { throwIfNoEntry: false })?.isDirectory();
	const glob = directory ? path.join(input, "**") : input;
	const root = fileKey((dynamic ? picomatch.scan(input).base : input) || ".");
	return { input, target, dynamic, directory, glob, root };
}

function destination(file, rule, dirs) {
	let name;
	if (rule.target === true) {
		name = file.startsWith(dirs.input) ? file.slice(dirs.input.length) : file;
	} else {
		// A leading slash denotes the site root, not the filesystem root.
		const target = rule.target.replace(/^\/+/, "");
		if (rule.directory) name = path.join(target, path.relative(rule.input, file));
		else if (rule.dynamic || rule.target.endsWith("/")) name = path.join(target, path.basename(file));
		else name = target;
	}
	const output = path.join(dirs.output, name);
	if (!dirContains(dirs.output, output)) {
		throw new BuildError(`Passthrough output must stay inside ${dirs.output}: ${output}`);
	}
	return output;
}

// Share one iterator so even a large media directory only has a bounded
// number of open files. Each destination directory is created once.
async function writeFiles(plan) {
	const entries = plan.entries();
	const directories = new Map();
	const worker = async () => {
		for (const [output, source] of entries) {
			const parent = path.dirname(output);
			try {
				if (!directories.has(parent)) directories.set(parent, mkdir(parent, { recursive: true }));
				await directories.get(parent);
				await copyFile(source, output);
			} catch (error) {
				throw new BuildError(`Could not copy ${source} to ${output}`, error);
			}
		}
	};
	await Promise.all(Array.from({ length: Math.min(16, plan.size) }, worker));
}

export default class TemplatePassthrough {
	constructor(config) {
		this.directories = config.directories;
		this.rules = Object.entries(config.passthroughCopies).map(([source, target]) => copyRule(source, target));
		this.globs = this.rules.map((rule) => rule.glob);
		this.watchRoots = this.rules.map((rule) => rule.root);
	}

	#sources(rule, changes) {
		if (!changes.length) {
			return rule.files ??= findFiles(rule.glob, [`${this.directories.output}**`]);
		}
		const matches = rule.matches ??= compileGlobs([rule.glob]);
		return changes.filter((file) => matches(file) && existsSync(file));
	}

	async copyAll(changes) {
		// A favicon can be copied to two destinations. Detect collisions before writing either.
		const plan = new Map();
		if (!this.rules.length) return plan;
		const matches = await Promise.all(this.rules.map((rule) => this.#sources(rule, changes)));
		for (const [index, files] of matches.entries()) {
			for (const file of files) {
				const output = destination(file, this.rules[index], this.directories);
				const previous = plan.get(output);
				if (previous && previous !== file) {
					throw new BuildError(`Both ${previous} and ${file} would copy to ${output}`);
				}
				plan.set(output, file);
			}
		}
		await writeFiles(plan);
		return plan;
	}
}
