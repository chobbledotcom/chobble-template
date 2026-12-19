import { enableCompileCache } from "node:module";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { getEnvValue } from "./src/Util/EnvironmentVars.cjs";

const help = `Usage: node engine/cli.js [options]

  --serve         Watch for changes and serve the site
  --port=8080     Set the development server port
  --watch         Rebuild on changes without a server
  --incremental   Rebuild only affected files
  --quiet         Suppress per-file logging
  --help          Show this help
  --version       Print the engine version`;

/**
 * @param {string[]} args
 * @returns {Promise<boolean>} Whether the initial build completed.
 */
export async function run(args) {
	const { values } = parseArgs({
		args,
		options: {
			serve: { type: "boolean" },
			port: { type: "string" },
			watch: { type: "boolean" },
			incremental: { type: "boolean" },
			quiet: { type: "boolean" },
			help: { type: "boolean" },
			version: { type: "boolean" },
		},
	});

	if (values.help) {
		console.log(help);
		return false;
	}

	if (!getEnvValue("SKIP_NODE_COMPILE_CACHE")) {
		enableCompileCache();
	}
	const { default: Core } = await import("./src/Core.js");
	if (values.version) {
		console.log(Core.getVersion());
		return false;
	}

	const runMode = values.serve ? "serve" : values.watch ? "watch" : "build";
	const core = new Core(undefined, undefined, {
		source: "cli",
		quietMode: values.quiet,
		runMode,
	});
	await core.init();
	if (values.incremental) {
		core.setIncrementalBuild(true);
	}

	if (runMode === "build") {
		await core.write();
		return true;
	}

	try {
		await core.watch();
		if (values.serve) {
			await core.serve(values.port);
		}
	} catch (error) {
		await core.close();
		throw error;
	}

	process.once("SIGINT", async () => {
		core.interrupt();
		await core.close();
	});
	return true;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
	await run(process.argv.slice(2));
}
