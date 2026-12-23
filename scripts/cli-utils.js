import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { parseArgs } from "node:util";
import { startServer } from "#media/browser-utils.js";

export const COMMON_OPTIONS_HELP = `  -h, --help              Show this help message
  -o, --output <path>     Output file path (single result only)
  -u, --base-url <url>    Base URL (default: http://localhost:8080)
  -t, --timeout <ms>      Timeout in milliseconds (default: 10000)
  -s, --serve <dir>       Start a server for the given directory
  --port <port>           Port for the server (default: 8080)`;

/**
 * @template {import("node:util").ParseArgsOptionsConfig} T
 * @typedef {{usage: string, directory: string, list: string, items: () => string[], options: T}} BrowserTool
 */

/**
 * @template {import("node:util").ParseArgsOptionsConfig} T
 * @param {BrowserTool<T>} tool
 * @param {string[]} [args]
 */
const parseBrowserArgs = (tool, args) => {
  const parsed = parseArgs({
    args,
    allowPositionals: true,
    options: {
      help: { type: "boolean", short: "h" },
      output: { type: "string", short: "o" },
      "output-dir": { type: "string", short: "d", default: tool.directory },
      "base-url": {
        type: "string",
        short: "u",
        default: "http://localhost:8080",
      },
      timeout: { type: "string", short: "t", default: "10000" },
      pages: { type: "boolean", short: "p" },
      serve: { type: "string", short: "s" },
      port: { type: "string", default: "8080" },
      [`list-${tool.list}`]: { type: "boolean" },
      ...tool.options,
    },
  });
  return { ...parsed, usage: tool.usage };
};

/**
 * @typedef {{ runCli: typeof runCli, logErrors: typeof logErrors, usageError: typeof usageError }} BrowserCliHelpers
 */

/**
 * @template {import("node:util").ParseArgsOptionsConfig} T
 * @param {BrowserTool<T>} tool
 * @param {(parsed: ReturnType<typeof parseBrowserArgs<T>>, helpers: BrowserCliHelpers) => Promise<void>} command
 * @returns {(args?: string[]) => Promise<void>}
 */
export const browserCommand = (tool, command) => async (args) => {
  const parsed = parseBrowserArgs(tool, args);
  if (Object.hasOwn(parsed.values, "help")) return console.log(tool.usage);
  if (Object.hasOwn(parsed.values, `list-${tool.list}`)) {
    return console.log(
      `\nAvailable ${tool.list}:\n  ${tool.items().join("\n  ")}`,
    );
  }
  await command(parsed, { runCli, logErrors, usageError });
};

/** @typedef {ReturnType<typeof parseBrowserArgs<{}>>} Invocation */

/**
 * Report a usage error and exit non-zero so wrappers see the failure.
 * @param {string} message
 * @param {string} usage
 */
export const usageError = (message, usage) => {
  console.error(`Error: ${message}`);
  console.error(usage);
  process.exit(1);
};

/**
 * @param {Array<{ pagePath: string, viewport?: string, error: string }>} errors
 */
export const logErrors = (errors) => {
  if (!errors.length) return false;
  console.error(`\nErrors: ${errors.length}`);
  for (const err of errors) {
    const label = "viewport" in err ? err.viewport : err.pagePath;
    console.error(`  ${label}: ${err.error}`);
  }
  return true;
};

/** @param {Invocation} parsed */
const pageInput = ({ values, positionals, usage }) => {
  if (!positionals.length) usageError("No page path provided", usage);
  if (values.output && positionals.length > 1) {
    usageError("--output requires a single page", usage);
  }
  return values.pages || positionals.length > 1 ? positionals : positionals[0];
};

/**
 * @typedef {{ outputDir: string, outputPath: string | undefined, baseUrl: string, timeout: number }} CommonRunOptions
 */

/**
 * @template {Record<string, unknown>} O
 * @param {Invocation} parsed
 * @param {O} options
 * @param {(input: string | string[], options: O & CommonRunOptions) => Promise<boolean>} run
 */
export const runCli = async (parsed, options, run) => {
  const input = pageInput(parsed);
  const { values, usage } = parsed;
  if (values.serve && !existsSync(values.serve)) {
    usageError(`Directory not found: ${values.serve}`, usage);
  }
  const server = values.serve
    ? await startServer(values.serve, Number.parseInt(values.port, 10))
    : null;
  try {
    const failed = await run(input, {
      ...options,
      outputDir: resolve(values["output-dir"]),
      outputPath: values.output,
      baseUrl: server ? server.baseUrl : values["base-url"],
      timeout: Number.parseInt(values.timeout, 10),
    });
    if (failed) process.exitCode = 1;
  } finally {
    await server?.stop();
  }
};
