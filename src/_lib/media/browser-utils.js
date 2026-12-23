import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { ensureDir } from "#eleventy/file-utils.js";
import { ROOT_DIR } from "#lib/paths.js";
import { log, error as logError } from "#utils/console.js";
import { isExternalUrl } from "#utils/url-utils.js";

const BROWSER_ARGS = [
  "--no-sandbox",
  "--disable-setuid-sandbox",
  "--disable-dev-shm-usage",
  "--disable-gpu",
  "--no-zygote",
];

/**
 * @template T
 * @template R
 * @template E
 * @param {T[]} items
 * @param {(item: T) => Promise<R>} operationFn
 * @param {(i: number, reason: Error) => E} makeErrorInfo
 * @param {boolean} [serial]
 * @returns {Promise<{ results: Awaited<R>[], errors: E[] }>}
 */
export const runBatchOperations = async (
  items,
  operationFn,
  makeErrorInfo,
  serial = false,
) => {
  const settled = serial
    ? await Array.fromAsync(items, async (item) => {
        const [outcome] = await Promise.allSettled([operationFn(item)]);
        return outcome;
      })
    : await Promise.allSettled(items.map(operationFn));
  return {
    results: settled.flatMap((r) =>
      r.status === "fulfilled" ? [r.value] : [],
    ),
    errors: settled.flatMap((r, i) =>
      r.status === "rejected" ? [makeErrorInfo(i, r.reason)] : [],
    ),
  };
};

/**
 * @typedef {{ port: number, baseUrl: string, stop: () => Promise<void> }} DevServerHandle
 */

/**
 * Serve a built site directory for browser automation (screenshots,
 * lighthouse). Uses the local dev server behind
 * `npm run serve` - with live reload off so pages are served exactly
 * as built, with no injected scripts.
 * @param {string} siteDir
 * @param {number} [port]
 * @returns {Promise<DevServerHandle>}
 */
export const startServer = async (siteDir, port = 8080) => {
  const { default: DevServer } = await import("@chobble/engine/dev-server");
  const server = new DevServer(siteDir, {
    liveReload: false,
    logger: { info: log, error: logError },
  });
  const url = await server.serve(port);
  return {
    port: Number(url.port || 80),
    baseUrl: url.origin,
    stop: () => server.close(),
  };
};

/**
 * @template R
 * @typedef {(path: string, options: object) => Promise<R>} PageOperation
 */

/**
 * @template {{close: () => Promise<void>}} B
 * @template {Record<string, unknown>} O
 * @template R
 * @param {{launch: (opts: {executablePath: string, args: string[]}) => Promise<B>, directory: string, defaults: O, fileEnding: (opts: O) => string, serial?: boolean}} tool
 * @param {(browser: B, url: string, outputPath: string, opts: O & {timeout: number}) => Promise<R>} operation
 */
export const createBrowserTool = (tool, operation) => {
  const defaults = {
    baseUrl: "http://localhost:8080",
    timeout: 10000,
    outputDir: join(ROOT_DIR, tool.directory),
    outputPath: null,
    ...tool.defaults,
  };

  /**
   * @param {B} browser
   * @param {string} path
   * @param {object} options
   */
  const perform = async (browser, path, options) => {
    const opts = { ...defaults, ...options };
    const url = isExternalUrl(path)
      ? path
      : `${opts.baseUrl}${path.startsWith("/") ? "" : "/"}${path}`;
    const buildPath = () => {
      const name =
        path.replace(/^\//, "").replace(/\/$/, "").replace(/\//g, "-") ||
        "home";
      return join(opts.outputDir, `${name}${tool.fileEnding(opts)}`);
    };
    const outputPath = opts.outputPath || buildPath();
    ensureDir(dirname(outputPath));
    return operation(browser, url, outputPath, opts);
  };
  const start = async () => {
    const executablePath =
      process.env.CHROME_PATH ||
      (await import("playwright")).chromium.executablePath();
    if (!existsSync(executablePath)) {
      throw new Error(
        "Browser not found. Run: npx playwright install chromium (or set CHROME_PATH)",
      );
    }
    return tool.launch({ args: BROWSER_ARGS, executablePath });
  };

  /**
   * @template T
   * @param {(operation: PageOperation<R>) => Promise<T>} run
   * @returns {Promise<T>}
   */
  const withBrowser = async (run) => {
    const [session] = await Promise.allSettled([start()]);
    // Single operations reject; batches report startup errors per target.
    if (session.status === "rejected") {
      return run(() => Promise.reject(session.reason));
    }
    try {
      return await run(perform.bind(null, session.value));
    } finally {
      await session.value.close();
    }
  };

  /** @param {string} path */
  const single = (path, options = {}) =>
    withBrowser((run) => run(path, options));

  /** @param {string[]} paths */
  const multiple = async (paths, options = {}) => {
    if (!paths.length) return { results: [], errors: [] };
    return withBrowser((run) =>
      runBatchOperations(
        paths,
        (path) => run(path, options),
        (i, reason) => ({ pagePath: paths[i], error: reason.message }),
        tool.serial,
      ),
    );
  };
  return { single, multiple, withBrowser };
};
