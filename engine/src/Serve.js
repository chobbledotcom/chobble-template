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

	async reload(config, files, copies, templates) {
		const { output, includes } = config.directories;
		if (output !== this.#output || path.join("/", config.pathPrefix) !== this.prefix) {
			await this.close();
			return this.start(config);
		}

		const cssOnly = files.every((file) =>
			file.endsWith(".css") && !file.startsWith(includes),
		);
		if (cssOnly) {
			const stylesheets = [];
			for (const [destination, source] of copies) {
				if (files.includes(source)) {
					stylesheets.push(path.join(this.prefix, path.relative(output, destination)));
				}
			}
			this.#server.broadcast({ type: "eleventy.reload", subtype: "css", build: { stylesheets } });
			return;
		}

		const pages = templates
			.filter(({ inputPath, outputPath }) => outputPath.endsWith(".html") && files.includes(inputPath))
			.map(({ url, content }) => ({ url: path.join(this.prefix, url), content: content.toString() }));
		this.#server.broadcast({ type: "eleventy.reload", build: { templates: pages } });
	}
}
