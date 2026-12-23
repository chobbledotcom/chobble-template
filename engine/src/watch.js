import { once } from "node:events";
import { existsSync } from "node:fs";
import chokidar from "chokidar";
import { compileGlobs } from "#engine/util/glob-matcher.js";
import { fileKey } from "#engine/util/path-normalizer.js";

/**
 * @typedef {"add" | "change" | "unlink"} WatchEvent
 * @typedef {(event: WatchEvent, path: string) => void} WatchHandler
 */

export class Watch {
  /** @type {import("chokidar").FSWatcher | undefined} */
  #chokidar;
  #closed = false;
  /** @type {Set<string>} */
  #files = new Set();

  /**
   * @param {WatchEvent} event
   * @param {string} path
   * @param {WatchHandler} onChange
   */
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
    /** @type {string[]} */
    const existing = [];
    /** @type {string[]} */
    const missing = [];
    for (const root of this.#files) {
      (existsSync(root) ? existing : missing).push(root);
    }
    return { existing, missing };
  }

  /**
   * @param {import("#engine/files.js").Files} files
   * @param {Iterable<string>} modules
   * @param {WatchHandler} onChange
   */
  async start(files, modules, onChange) {
    for (const target of files.watchTargets) this.#files.add(target);
    for (const file of modules) this.#files.add(file);

    const excluded = compileGlobs(files.watchIgnores);
    const options = {
      ignoreInitial: true,
      awaitWriteFinish: { stabilityThreshold: 150, pollInterval: 25 },
      /** @param {string} file */
      ignored: (file) => file !== "." && file !== "./" && excluded(file),
    };

    // Missing paths count twice toward Chokidar's ready event. Add them
    // only after existing files are listening or the first edit can be lost.
    const { existing, missing } = this.#partitionRoots();
    this.#chokidar = chokidar.watch(existing, options);
    if (existing.length) await once(this.#chokidar, "ready");
    if (missing.length) this.#chokidar.add(missing);
    /** @type {WatchEvent[]} */
    const events = ["add", "change", "unlink"];
    for (const event of events) {
      this.#chokidar.on(event, (path) =>
        this.#handleEvent(event, path, onChange),
      );
    }
  }

  /** @param {Iterable<string>} files */
  addModules(files) {
    for (const file of files) {
      if (this.#files.has(file)) continue;
      this.#files.add(file);
      this.#chokidar?.add(file);
    }
  }

  close() {
    this.#closed = true;
    return this.#chokidar?.close();
  }
}
