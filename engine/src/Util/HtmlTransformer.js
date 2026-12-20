import { extname } from "node:path";
import posthtml from "posthtml";

export class HtmlTransformer {
	#plugins = new Map();

	addPosthtmlPlugin(extensions, plugin, { priority = 0, enabled } = {}) {
		for (const extension of extensions.split(",")) {
			const plugins = this.#plugins.get(extension) ?? [];
			plugins.push({ plugin, priority, enabled });
			plugins.sort((a, b) => b.priority - a.priority);
			this.#plugins.set(extension, plugins);
		}
	}

	async transformContent(content, context) {
		const plugins = this.#plugins.get(extname(context.outputPath).slice(1));
		if (!plugins) return content;

		// Avoid parsing or reserializing markup when every plugin is disabled.
		let processor;
		for (const { plugin, enabled } of plugins) {
			if (enabled && !enabled(context)) continue;
			processor ??= posthtml();
			processor.use(plugin(context));
		}
		if (!processor) return content;

		const result = await processor.process(content, {
			xmlMode: false,
			recognizeNoValueAttribute: true,
			closingSingleTag: "closeAs",
		});
		return result.html;
	}
}
