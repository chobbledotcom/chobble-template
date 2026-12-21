import DevServer from "@chobble/dev-server";
import { TemplatePath } from "@11ty/eleventy-utils";
import PathPrefixer from "./Util/PathPrefixer.js";

export default class Serve {
	#server;
	#config;

	constructor(logger, port = 8080) {
		this.port = port;
		this.logger = logger;
	}

	async start(config) {
		this.#config = config;
		this.prefix = PathPrefixer.normalizePathPrefix(config.pathPrefix);
		this.#server = new DevServer(config.directories.output, {
			logger: this.logger,
			pathPrefix: this.prefix,
			onRequest: config.serverRoutes,
		});
		const url = await this.#server.serve(this.port);
		return url.href;
	}

	close() {
		return this.#server?.close();
	}

	sendError(message) {
		this.#server.broadcast({ type: "eleventy.error", message });
	}

	async reload(config, files, copies, templates) {
		const { output, includes } = config.directories;
		if (config !== this.#config) {
			if (output !== this.#config.directories.output || config.pathPrefix !== this.#config.pathPrefix) {
				await this.close();
				return this.start(config);
			}
			// Replace plugin closures without disconnecting live-reload clients.
			this.#server.setRoutes(config.serverRoutes);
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
			this.#server.broadcast({ type: "eleventy.reload", subtype: "css", build: { stylesheets } });
			return;
		}

		const pages = templates
			.filter(({ inputPath, outputPath }) => outputPath.endsWith(".html") && files.includes(inputPath))
			.map(({ url, content }) => ({ url: PathPrefixer.joinUrlParts(this.prefix, url), content: content.toString() }));
		this.#server.broadcast({ type: "eleventy.reload", build: { templates: pages } });
	}
}
