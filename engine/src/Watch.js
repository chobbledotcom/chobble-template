import { existsSync } from "node:fs";
import { once } from "node:events";
import chokidar from "chokidar";
import { compileGlobs } from "./Util/GlobMatcher.js";

export class Watch {
	#chokidar;
	#files = new Set();

	async start(files, modules, onChange) {
		for (const target of files.watchTargets) this.#files.add(target);
		for (const file of modules) this.#files.add(file);

		const excluded = compileGlobs(files.watchIgnores);
		const options = {
			ignoreInitial: true,
			awaitWriteFinish: { stabilityThreshold: 150, pollInterval: 25 },
			ignored: (file) => file !== "." && excluded(file),
		};

		// Missing paths count twice toward Chokidar's ready event. Add them
		// only after existing files are listening or the first edit can be lost.
		const existing = [];
		const missing = [];
		for (const root of this.#files) (existsSync(root) ? existing : missing).push(root);
		this.#chokidar = chokidar.watch(existing, options);
		if (existing.length) await once(this.#chokidar, "ready");
		if (missing.length) this.#chokidar.add(missing);
		for (const event of ["add", "change", "unlink"]) {
			this.#chokidar.on(event, (path) => onChange(event, path));
		}
	}

	addModules(files) {
		for (const file of files) {
			if (this.#files.has(file)) continue;
			this.#files.add(file);
			this.#chokidar.add(file);
		}
	}

	close() {
		return this.#chokidar?.close();
	}
}
