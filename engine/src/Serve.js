import { Merge, TemplatePath } from "@11ty/eleventy-utils";

function stringifyOptions(options) {
	return JSON.stringify(options, function replacer(key, value) {
		if (typeof value === "function") {
			return value.toString();
		}

		return value;
	});
}

import { createDebug } from "./Util/DebugLogUtil.js";
import PathPrefixer from "./Util/PathPrefixer.js";

const debug = createDebug("Serve");

const DEFAULT_SERVER_OPTIONS = {
	port: 8080,
	// pathPrefix: "/",
	// setup: function() {},
	// ready: function(server) {},
	// logger: { log: function() {}, info: function() {}, error: function() {} }
};

export default class Serve {
	#options;
	#savedConfigOptions;
	#initOptionsFetched = false;
	#logger;

	get logger() {
		if (!this.#logger) {
			throw new Error("Internal error: missing ConsoleLogger instance.");
		}

		return this.#logger;
	}

	set logger(logger) {
		this.#logger = logger;
	}

	// TODO directorynorm
	setOutputDir(outputDir) {
		// TODO check if this is different and if so, restart server (if already running)
		// This applies if you change the output directory in your config file during watch/serve
		this.outputDir = outputDir;
	}

	getForcedOutputLogger() {
		// Server logging overrides verbose values.
		return {
			log: (message) => {
				return this.logger.logWithOptions({ message, force: true });
			},
			info: (message) => {
				return this.logger.logWithOptions({ message, type: "info", force: true });
			},
			warn: (message) => {
				return this.logger.logWithOptions({ message, type: "warn", force: true });
			},
			error: (message) => {
				return this.logger.logWithOptions({ message, type: "error", force: true });
			},
		};
	}

	get options() {
		if (this.#options) {
			return this.#options;
		}

		this.#options = Object.assign(
			{
				pathPrefix: PathPrefixer.normalizePathPrefix(this.config.pathPrefix),
				logger: this.getForcedOutputLogger(),
				onClientMessage: async ({ id, type, data, timestamp }) => {
					// do nothing
				},
			},
			DEFAULT_SERVER_OPTIONS,
			this.config.serverOptions,
		);

		this.#savedConfigOptions = this.config.serverOptions;

		if (!this.#initOptionsFetched && this.getSetupCallback()) {
			throw new Error(
				"Init options have not yet been fetched in the setup callback. This probably means that `init()` has not yet been called.",
			);
		}

		return this.#options;
	}

	get server() {
		if (!this._server) {
			throw new Error("Missing server instance. Did you call .initServerInstance?");
		}

		return this._server;
	}

	async initServerInstance() {
		if (this._server) {
			return;
		}

		const { default: serverModule } = await import("@11ty/eleventy-dev-server");
		this._server = serverModule.getServer("eleventy-server", this.outputDir, this.options);
	}

	getSetupCallback() {
		let setupCallback = this.config.serverOptions.setup;
		if (setupCallback && typeof setupCallback === "function") {
			return setupCallback;
		}
	}

	async #init() {
		let setupCallback = this.getSetupCallback();
		if (setupCallback) {
			let opts = await setupCallback();
			this.#initOptionsFetched = true;

			if (opts) {
				Merge(this.options, opts);
			}
		}
	}

	async init() {
		if (!this._initPromise) {
			this._initPromise = this.#init();
		}

		return this._initPromise;
	}

	// Port comes in here from --port on the command line
	async serve(port) {
		this._commandLinePort = port;

		await this.init();
		await this.initServerInstance();

		this.server.serve(port || this.options.port);

		if (typeof this.config.serverOptions?.ready === "function") {
			if (typeof this.server.ready === "function") {
				// Dev Server 2.0.7+
				// wait for ready promise to resolve before triggering ready callback
				await this.server.ready();
				await this.config.serverOptions?.ready(this.server);
			} else {
				throw new Error(
					"The `ready` option in Eleventy’s `setServerOptions` method requires a `ready` function on the Dev Server instance. If you’re using Eleventy Dev Server, you will need Dev Server 2.0.7+ or newer to use this feature.",
				);
			}
		}
	}

	async close() {
		if (this._server) {
			await this._server.close();

			this._server = undefined;
		}
	}

	async sendError({ error }) {
		if (this._server) {
			await this.server.sendError({
				error,
			});
		}
	}

	// Restart the server entirely
	async restart() {
		// Blow away cached options
		this.#options = undefined;

		await this.close();

		// saved --port in `serve()`
		await this.serve(this._commandLinePort);
	}

	hasOptionsChanged() {
		return (
			stringifyOptions(this.config.serverOptions) !== stringifyOptions(this.#savedConfigOptions)
		);
	}

	// Live reload the server
	async reload(files, copies, templates) {
		if (!this._server) {
			return;
		}

		// Restart the server if the options have changed
		if (this.hasOptionsChanged()) {
			debug("Server options changed, we’re restarting the server");
			await this.restart();
			return;
		}

		const includes = this.config.directories.includes;
		const cssOnly = files.every((file) =>
			file.endsWith(".css") && !TemplatePath.startsWithSubPath(file, includes),
		);
		const stylesheets = [];
		for (const [output, source] of copies) {
			if (source.endsWith(".css") && files.includes(source)) {
				stylesheets.push("/" + TemplatePath.stripLeadingSubPath(output, this.outputDir));
			}
		}

		const prefix = PathPrefixer.normalizePathPrefix(this.config.pathPrefix);
		await this.server.reload({
			files,
			subtype: cssOnly ? "css" : undefined,
			build: {
				stylesheets,
				templates: templates.map(({ url, inputPath, content }) => ({
					url: PathPrefixer.joinUrlParts(prefix, url),
					inputPath,
					content,
				})),
			},
		});
	}
}
