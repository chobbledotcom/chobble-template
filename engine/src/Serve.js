import DevServer from "@chobble/dev-server";
import { posix as path } from "node:path";

export default class Serve {
	#server;
	#output;

	constructor(logger, port = 8080) {
		this.port = port;
		this.logger = logger;
	}

	async start(config) {
		this.#output = config.directories.output;
		this.prefix = path.join("/", config.pathPrefix);
		this.#server = new DevServer(this.#output, {
			logger: this.logger,
			pathPrefix: this.prefix,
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

	async reload(config, files, copies) {
		const { output, includes } = config.directories;
		if (output !== this.#output || path.join("/", config.pathPrefix) !== this.prefix) {
			await this.close();
			return this.start(config);
		}

		const sass = (file) => config.stylesheet && file.endsWith(".scss");
		const cssOnly = files.every((file) =>
			sass(file) || (file.endsWith(".css") && !file.startsWith(includes)),
		);
		if (cssOnly) {
			const stylesheets = files.some(sass) ? [path.join(this.prefix, config.stylesheet.url)] : [];
			for (const [destination, source] of copies) {
				if (files.includes(source)) {
					stylesheets.push(path.join(this.prefix, path.relative(output, destination)));
				}
			}
			this.#server.broadcast({ type: "eleventy.reload", subtype: "css", build: { stylesheets } });
			return;
		}

		this.#server.broadcast({ type: "eleventy.reload" });
	}
}
