import DevServer from "@11ty/eleventy-dev-server";
import { TemplatePath } from "@11ty/eleventy-utils";
import PathPrefixer from "./Util/PathPrefixer.js";

export default class Serve {
	#server;
	#config;
	#routes = {};

	constructor(logger, port = 8080) {
		this.port = port;
		this.logger = {
			log: (message) => logger.forceLog(message),
			info: (message) => logger.logWithOptions({ message, type: "info", force: true }),
			error: (message) => logger.logWithOptions({ message, type: "error", force: true }),
		};
	}

	async start(config) {
		this.#config = config;
		this.prefix = PathPrefixer.normalizePathPrefix(config.pathPrefix);
		this.#routes = { ...config.serverRoutes };
		this.#server = DevServer.getServer("chobble", config.directories.output, {
			logger: this.logger,
			pathPrefix: this.prefix,
			onRequest: this.#routes,
		});
		this.#server.serve(this.port);
		await this.#server.ready();
		return this.#server.getServerUrl("localhost");
	}

	close() {
		return this.#server.close();
	}

	sendError(error) {
		this.#server.sendError({ error });
	}

	async reload(config, files, copies, templates) {
		const { output, includes } = config.directories;
		if (config !== this.#config) {
			if (output !== this.#config.directories.output || config.pathPrefix !== this.#config.pathPrefix) {
				await this.close();
				return this.start(config);
			}
			// The server retains this table. Replace plugin closures on config
			// reload without disconnecting the browser's live-reload socket.
			for (const route of Object.keys(this.#routes)) delete this.#routes[route];
			Object.assign(this.#routes, config.serverRoutes);
			this.#config = config;
		}

		const cssOnly = files.every((file) =>
			file.endsWith(".css") && !TemplatePath.startsWithSubPath(file, includes),
		);
		if (cssOnly) {
			const stylesheets = [];
			for (const [destination, source] of copies) {
				if (files.includes(source)) {
					const url = TemplatePath.stripLeadingSubPath(destination, output);
					stylesheets.push(PathPrefixer.joinUrlParts(this.prefix, url));
				}
			}
			this.#server.reload({ files, subtype: "css", build: { stylesheets } });
			return;
		}

		const changed = templates.filter(({ inputPath }) => files.includes(inputPath));
		this.#server.reload({
			files,
			build: {
				templates: changed.map(({ url, inputPath, content }) => ({
					url: PathPrefixer.joinUrlParts(this.prefix, url),
					inputPath,
					content,
				})),
			},
		});
	}
}
