import { once } from "node:events";
import { existsSync } from "node:fs";
import chokidar from "chokidar";
import { compileGlobs } from "./Util/GlobMatcher.js";
import { fileKey } from "./Util/PathNormalizer.js";

export class Watch {
  #chokidar;
  #closed = false;
  #files = new Set();

  #handleEvent(event, path, onChange) {
    // Chokidar closes a single-file watch right after emitting unlink when
    // other roots exist. Re-register after _closePath so recreation fires add.
    if (event === "unlink" && this.#files.has(fileKey(path))) {
      queueMicrotask(() => {
        if (!this.#closed) this.#chokidar?.add(path);
      });
    }
    onChange(event, path);
  }

  #partitionRoots() {
    const existing = [];
    const missing = [];
    for (const root of this.#files) {
      (existsSync(root) ? existing : missing).push(root);
    }
    return { existing, missing };
  }

  async start(files, modules, onChange) {
    for (const target of files.watchTargets) this.#files.add(target);
    for (const file of modules) this.#files.add(file);

    const excluded = compileGlobs(files.watchIgnores);
    const options = {
      ignoreInitial: true,
      awaitWriteFinish: { stabilityThreshold: 150, pollInterval: 25 },
      ignored: (file) => file !== "." && file !== "./" && excluded(file),
    };

    // Missing paths count twice toward Chokidar's ready event. Add them
    // only after existing files are listening or the first edit can be lost.
    const { existing, missing } = this.#partitionRoots();
    this.#chokidar = chokidar.watch(existing, options);
    if (existing.length) await once(this.#chokidar, "ready");
    if (missing.length) this.#chokidar.add(missing);
    for (const event of ["add", "change", "unlink"]) {
      this.#chokidar.on(event, (path) =>
        this.#handleEvent(event, path, onChange),
      );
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
    this.#closed = true;
    return this.#chokidar?.close();
  }
}
