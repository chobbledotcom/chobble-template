import { existsSync, statSync } from "node:fs";
import { once } from "node:events";
import { posix as path } from "node:path";
import { normalizeSeparators, stripDotSlash } from "./Util/PathNormalizer.js";
import chokidar from "chokidar";
import picomatch from "picomatch";
import { compileGlobs } from "./Util/GlobMatcher.js";

export class Watch {
	#chokidar;
	#files = new Set();

	constructor(config) {
		this.config = config;
	}

	async start(files, modules) {
		const roots = new Set();
		const globs = [];
		const targets = [...files.watchTargets];
		const resets = [];
		for (const [target, reset] of this.config.additionalWatchTargets) {
			const file = normalizeSeparators(target || ".");
			const pattern = statSync(file, { throwIfNoEntry: false })?.isDirectory() ? path.join(file, "**") : file;
			targets.push(pattern);
			if (reset) resets.push(pattern);
		}
		this.resetsConfig = compileGlobs(resets);
		for (const target of targets) {
			const pattern = stripDotSlash(target);
			const { base, isGlob } = picomatch.scan(pattern);
			if (isGlob) globs.push(pattern);
			else this.#files.add(pattern);
			roots.add(base || ".");
		}
		for (const file of modules) this.#files.add(stripDotSlash(file));
		for (const file of this.#files) roots.add(file);

		const excluded = compileGlobs(files.watchIgnores);
		const included = compileGlobs(globs);
		const options = {
			ignoreInitial: true,
			awaitWriteFinish: { stabilityThreshold: 150, pollInterval: 25 },
			...this.config.chokidarConfig,
			ignored: (file, stats) => {
				if (file === ".") return false;
				if (excluded(file)) return true;
				// Chokidar probes paths before stat, then calls again with metadata.
				if (!stats || stats.isDirectory()) return false;
				return !this.#files.has(stripDotSlash(file)) && !included(file);
			},
		};

		// Missing paths count twice toward Chokidar's ready event. Add them
		// only after existing files are listening or the first edit can be lost.
		const existing = [];
		const missing = [];
		for (const root of roots) (existsSync(root) ? existing : missing).push(root);
		this.#chokidar = chokidar.watch(existing, options);
		if (existing.length) await once(this.#chokidar, "ready");
		if (missing.length) this.#chokidar.add(missing);
	}

	addModules(files) {
		for (const file of files) {
			const name = stripDotSlash(file);
			if (this.#files.has(name)) continue;
			this.#files.add(name);
			this.#chokidar.add(name);
		}
	}

	on(event, callback) {
		this.#chokidar.on(event, callback);
	}

	close() {
		return this.#chokidar?.close();
	}
}
