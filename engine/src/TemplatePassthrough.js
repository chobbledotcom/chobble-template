import { copyFile, mkdir } from "node:fs/promises";
import { posix as path } from "node:path";
import { TemplatePath } from "@11ty/eleventy-utils";
import BaseError from "./Errors/BaseError.js";
import DirContains from "./Util/DirContains.js";
import { isDynamicPattern, isGlobMatch } from "./Util/GlobMatcher.js";

class PassthroughError extends BaseError {}

function copyRule(source, target, existsCache) {
	const input = TemplatePath.normalize(source);
	const dynamic = isDynamicPattern(input);
	const directory = !dynamic && existsCache.isDirectory(input);
	const glob = directory ? path.join(input, "**") : input;
	return { input, target, dynamic, directory, glob };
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
	if (!DirContains(dirs.output, output)) {
		throw new PassthroughError(`Passthrough output must stay inside ${dirs.output}: ${output}`);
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
				throw new PassthroughError(`Could not copy ${source} to ${output}`, error);
			}
		}
	};
	await Promise.all(Array.from({ length: Math.min(16, plan.size) }, worker));
}

export default class TemplatePassthrough {
	constructor({ templateConfig, fileSystemSearch, incrementalFiles, dryRun }) {
		this.directories = templateConfig.directories;
		this.existsCache = templateConfig.existsCache;
		this.search = fileSystemSearch;
		this.changes = incrementalFiles;
		this.dryRun = dryRun;
		this.rules = Object.entries(templateConfig.getConfig().passthroughCopies).map(
			([source, target]) => copyRule(source, target, this.existsCache),
		);
		this.globs = this.rules.map((rule) => rule.glob);
	}

	#sources(glob) {
		if (this.changes.length) {
			return this.changes.filter((file) => isGlobMatch(file, [glob]) && this.existsCache.exists(file));
		}
		return this.search.search("passthrough", glob, {
			expandDirectories: false,
			ignore: [`${this.directories.output}**`],
		});
	}

	async copyAll() {
		// Key by destination: favicon files intentionally appear both under
		// assets/ and at the site root. Detect collisions before any writes.
		const plan = new Map();
		if (this.dryRun || !this.rules.length) return plan;
		const matches = await Promise.all(this.globs.map((glob) => this.#sources(glob)));
		for (const [index, files] of matches.entries()) {
			for (const file of files) {
				const output = destination(file, this.rules[index], this.directories);
				const previous = plan.get(output);
				if (previous && previous !== file) {
					throw new PassthroughError(`Both ${previous} and ${file} would copy to ${output}`);
				}
				plan.set(output, file);
			}
		}
		await writeFiles(plan);
		return plan;
	}
}
