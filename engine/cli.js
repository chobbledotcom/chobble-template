import { enableCompileCache } from "node:module";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

const help = `Usage: node engine/cli.js [options]

  --serve         Watch for changes and serve the site
  --port=8080     Set the development server port
  --watch         Rebuild on changes without a server
  --incremental   Rebuild only affected files
  --quiet         Suppress per-file logging
  --help          Show this help
  --version       Print the engine version`;

const BOOL = /** @type {const} */ ({ type: "boolean" });
const CLI_OPTIONS = /** @type {const} */ ({
  serve: BOOL,
  watch: BOOL,
  incremental: BOOL,
  quiet: BOOL,
  help: BOOL,
  version: BOOL,
  port: { type: "string" },
});

/**
 * @param {{ serve?: boolean, watch?: boolean }} values
 * @returns {"serve" | "watch" | "build"}
 */
function getRunMode(values) {
  if (values.serve) return "serve";
  return values.watch ? "watch" : "build";
}

/**
 * @param {import("#engine/core.js").default} core
 * @param {"serve" | "watch" | "build"} runMode
 * @param {boolean | undefined} serve
 * @param {string | undefined} port
 */
async function executeRun(core, runMode, serve, port) {
  if (runMode === "build") {
    await core.write();
    return;
  }
  await core.watch();
  if (serve) await core.serve(port === undefined ? undefined : Number(port));
  process.once("SIGINT", () => core.close());
}

/**
 * @param {string[]} args
 * @returns {Promise<boolean>} Whether the initial build completed.
 */
export async function run(args) {
  const { values } = parseArgs({ args, options: CLI_OPTIONS });

  if (values.help) {
    console.log(help);
    return false;
  }

  if (values.version) {
    const { default: pkg } = await import("#engine-pkg", {
      with: { type: "json" },
    });
    console.log(pkg.version);
    return false;
  }

  if (!process.env.ELEVENTY_SKIP_NODE_COMPILE_CACHE) {
    enableCompileCache();
  }
  const { default: Core } = await import("#engine/core.js");

  const runMode = getRunMode(values);
  const core = new Core({
    quietMode: values.quiet,
    incremental: values.incremental,
    runMode,
  });

  try {
    await executeRun(core, runMode, values.serve, values.port);
    return true;
  } catch (error) {
    const { reportFatal } = await import("#engine/util/console-logger.js");
    reportFatal(error, "Build failed");
    await core.close();
    return false;
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  await run(process.argv.slice(2));
}
