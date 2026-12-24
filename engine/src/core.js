import { styleText } from "node:util";
import {
  BuildError,
  formatError,
  withBuildErrorAsync,
} from "#engine/errors.js";
import { Files } from "#engine/files.js";
import { reloadEvent } from "#engine/serve.js";
import { CONFIG_FILE, loadConfig } from "#engine/template-config.js";
import { writeSite } from "#engine/template-writer.js";
import ConsoleLogger, { reportFatal } from "#engine/util/console-logger.js";
import {
  fileKey,
  normalizePathPrefix,
  stripDotSlash,
} from "#engine/util/path-normalizer.js";
import { WatchedModules } from "#engine/util/project-modules.js";
import pkg from "#engine-pkg" with { type: "json" };

/**
 * Engine lifecycle controller for builds, watch mode, and preview serving.
 * The file index and compiled functions cannot survive a change of directories.
 * Site modules read ELEVENTY_RUN_MODE at import time.
 * An add followed by a change still needs inserting into the file index.
 * Watch rebuilds own a snapshot; edits arriving mid-build form the next batch.
 * Newly resolved dependencies are watched even after a failed rebuild so
 * fixing a throwing helper recovers on the next edit.
 *
 * @typedef {import("#engine/template-config.js").RuntimeConfig} RuntimeConfig
 * @typedef {import("#engine/watch.js").WatchEvent} WatchEvent
 * @typedef {import("#dev-server/server.js").default} DevServerInstance
 */

export default class Core {
  #logger = new ConsoleLogger();
  /** @type {WatchedModules | undefined} */
  #modules;
  /** @type {import("#engine/watch.js").Watch | undefined} */
  #watcher;
  /** @type {DevServerInstance | undefined} */
  #server;
  /** @type {number | undefined} */
  #port;
  /** @type {Map<string, WatchEvent>} */
  #pending = new Map();
  /** @type {ReturnType<typeof setTimeout> | undefined} */
  #timer;
  #building = false;
  /** @type {Promise<unknown> | undefined} */
  #closing;
  /** @type {RuntimeConfig | undefined} */
  config;
  /** @type {Files | undefined} */
  files;

  /** @param {{ quietMode?: boolean, incremental?: boolean, runMode?: string, input?: string, output?: string }} [options] */
  constructor(options = {}) {
    this.options = options;
  }

  #requireModules() {
    if (!this.#modules) throw new Error("Watch modules not initialized.");
    return this.#modules;
  }

  #requireConfig() {
    if (!this.config) throw new Error("Engine not configured.");
    return this.config;
  }

  async #configure() {
    process.env.ELEVENTY_RUN_MODE =
      this.options.runMode === undefined ? "build" : this.options.runMode;
    this.config = await loadConfig(this.options, this.#logger);
    this.#logger.isVerbose = !this.options.quietMode;
  }

  async write() {
    await this.#build([]);
  }

  /**
   * @param {string[]} changes
   * @param {boolean} [reset]
   */
  async #build(changes, reset = false) {
    const start = performance.now();
    if (!this.config || reset) await this.#configure();
    else if (!changes.length) this.config.templateCache.clear();
    const config = this.#requireConfig();
    if (reset || !this.files || !changes.length) this.files = new Files(config);
    await withBuildErrorAsync("Error running eleventy.before", () =>
      config.emit("eleventy.before"),
    );
    const result = await writeSite(
      config,
      this.files,
      reset ? [] : changes,
      this.options,
    );
    await config.emit("eleventy.after", { dir: config.directories });
    this.#logBuild(result, performance.now() - start);
    return result.copies;
  }

  /**
   * @param {{ copies: Map<string, string>, skipCount: number, writeCount: number }} result
   * @param {number} elapsed
   */
  #logBuild({ copies, skipCount, writeCount }, elapsed) {
    const copied = copies.size
      ? `Copied ${styleText("bold", String(copies.size))} `
      : "";
    const written = `Wrote ${styleText("bold", String(writeCount))} ${writeCount === 1 ? "file" : "files"}`;
    const skipped = skipCount ? ` (skipped ${skipCount})` : "";
    const duration = styleText("bold", (elapsed / 1000).toFixed(2));
    const average =
      elapsed >= 1000 && writeCount > 1
        ? `${(elapsed / writeCount).toFixed(1)}ms each, `
        : "";
    const version = styleText(
      "gray",
      `(${average}v${pkg.version}, ${stripDotSlash(CONFIG_FILE)})`,
    );
    this.#logger.log(
      styleText(
        "green",
        `${copied}${written}${skipped} in ${duration} seconds ${version}`,
      ),
    );
  }

  async watch() {
    this.#modules = new WatchedModules();
    this.#pending = new Map();
    try {
      await this.write();
      await this.#startWatch();
      this.#logger.log("Waiting…");
    } catch (error) {
      await this.close();
      throw error;
    }
  }

  async #startWatch() {
    const { Watch } = await import("#engine/watch.js");
    await this.#watcher?.close();
    if (this.#closing || !this.files || !this.#modules) return;
    this.#watcher = new Watch();
    await this.#watcher.start(
      this.files,
      this.#modules.files(),
      (event, path) => this.#enqueue(event, path),
    );
  }

  /**
   * @param {WatchEvent} event
   * @param {string} path
   */
  #enqueue(event, path) {
    if (this.#closing) return;
    const file = fileKey(path);
    const action = { add: "added", change: "changed", unlink: "deleted" }[
      event
    ];
    this.#logger.log(`File ${action}: ${stripDotSlash(file)}`);
    if (event !== "change" || !this.#pending.has(file))
      this.#pending.set(file, event);
    if (this.#building) return;
    clearTimeout(this.#timer);
    this.#timer = setTimeout(() => this.#drain(), 100);
  }

  /**
   * @param {unknown} error
   * @param {Map<string, WatchEvent>} batch
   */
  #handleWatchBuildError(error, batch) {
    if (!(error instanceof BuildError)) throw error;
    const message = formatError(error);
    this.#logger.error(`Watch build failed:\n${message}`);
    this.#server?.broadcast({ type: "eleventy.error", message });
    // Retry every unpublished input, but only when another edit arrives.
    const queued = this.#pending;
    this.#pending = batch;
    if (!queued.size) return false;
    for (const [file, event] of queued) batch.set(file, event);
    return true;
  }

  async #runPendingBatch() {
    const batch = this.#pending;
    this.#pending = new Map();
    try {
      await this.#rebuild(batch);
      await this.#requireConfig().emit("eleventy.afterwatch");
      return true;
    } catch (error) {
      return this.#handleWatchBuildError(error, batch);
    }
  }

  async #drain() {
    this.#building = true;
    try {
      while (this.#pending.size && !this.#closing) {
        if (!(await this.#runPendingBatch())) break;
      }
      if (!this.#closing) this.#logger.log("Waiting…");
    } catch (error) {
      reportFatal(error, "Watch failed");
      await this.close();
    } finally {
      this.#building = false;
    }
  }

  /**
   * @param {string[]} changes
   * @param {Map<string, string>} copies
   */
  async #syncServer(changes, copies) {
    const server = this.#server;
    if (!server) return;
    const config = this.#requireConfig();
    if (
      server.dir !== config.directories.output ||
      server.prefix !== normalizePathPrefix(config.pathPrefix)
    ) {
      await server.close();
      if (!this.#closing) await this.serve(this.#port);
      return;
    }
    server.broadcast(reloadEvent(server.prefix, config, changes, copies));
  }

  /**
   * @param {Map<string, WatchEvent>} batch
   * @param {boolean} reset
   */
  #invalidateBatch(batch, reset) {
    const config = this.#requireConfig();
    for (const [file, event] of batch) {
      if (!reset && event !== "change") this.files = undefined;
      config.templateCache.delete(file);
    }
  }

  /** @param {boolean} [force] */
  async #syncWatch(force = false) {
    if (this.#closing || !this.#watcher || !this.#modules) return;
    const files = this.#modules.takeNewFiles();
    if (force || (files.size > 0 && !this.#watcher.hasAll(files))) {
      await this.#startWatch();
    }
  }

  /**
   * @param {string[]} changes
   * @param {boolean} reset
   * @param {boolean} rewatch
   */
  async #buildAndWatch(changes, reset, rewatch) {
    try {
      const copies = await this.#build(changes, reset);
      await this.#syncWatch(rewatch);
      return copies;
    } catch (error) {
      await this.#syncWatch();
      throw error;
    }
  }

  /** @param {Map<string, WatchEvent>} batch */
  async #rebuild(batch) {
    const changes = Array.from(batch.keys());
    const affected = this.#requireModules().invalidate(changes);
    const reset = affected.has(CONFIG_FILE) || changes.includes(CONFIG_FILE);
    const ignoresChanged = changes.some((file) =>
      this.files?.ignoreFiles.has(file),
    );
    this.#invalidateBatch(batch, reset);
    this.#logger.log(`Build starting…${reset ? " (configuration reset)" : ""}`);
    // The image logger releases its old before/after hooks on reset.
    if (reset) await this.#requireConfig().emit("eleventy.reset");
    const copies = await this.#buildAndWatch(
      ignoresChanged ? [] : changes,
      reset,
      reset || ignoresChanged,
    );
    if (this.#closing) return;
    await this.#syncServer(changes, copies);
  }

  /** @param {number | undefined} port */
  async serve(port) {
    const { default: DevServer } = await import("#dev-server/server.js");
    const { directories, pathPrefix } = this.#requireConfig();
    this.#port = port;
    this.#server = new DevServer(directories.output, {
      logger: this.#logger,
      pathPrefix,
    });
    return (await this.#server.serve(port)).href;
  }

  close() {
    if (!this.#closing) {
      clearTimeout(this.#timer);
      this.#modules?.close();
      this.#closing = Promise.all([
        this.#server?.close(),
        this.#watcher?.close(),
      ]);
    }
    return this.#closing;
  }
}
