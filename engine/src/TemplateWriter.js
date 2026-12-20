import Template from "./Template.js";
import TemplateMap from "./TemplateMap.js";
import BaseError from "./Errors/BaseError.js";
import { TemplateDepGraph } from "./Util/TemplateDepGraph.js";

class TemplateError extends BaseError {}

export default class TemplateWriter {
	copyCount = 0;
	writeCount = 0;
	skippedCount = 0;

	constructor(build, files) {
		this.build = build;
		this.files = files;
	}

	#changedInputs(paths) {
		const { incrementalFiles, extensionMap } = this.build;
		if (!incrementalFiles.length) return;
		const inputs = new Set(paths);
		const changed = new Set(incrementalFiles);
		for (const path of incrementalFiles) {
			// Deletions, sidecars and other untracked inputs need a full render.
			if (!inputs.has(path)) return;
			const extension = extensionMap.getKey(path);
			if (extensionMap.compilers.has(extension)) {
				// An SCSS partial can affect every output of the same compiler.
				for (const input of paths) {
					if (input.endsWith(`.${extension}`)) changed.add(input);
				}
			}
		}
		return changed;
	}

	async #entry(inputPath, changed) {
		const { templates, templateConfig, templateData, extensionMap } = this.build;
		let template = templates?.get(inputPath);
		if (template) {
			template.resetCachedTemplate({ templateData, extensionMap, eleventyConfig: templateConfig });
			template.reset();
			if (!changed || changed.has(inputPath)) template.resetCaches();
		} else {
			template = new Template(inputPath, templateData, extensionMap, templateConfig);
			template.logger = templateConfig.userConfig.logger;
			templates?.set(inputPath, template);
		}
		return { inputPath, template, data: await template.getData() };
	}

	async #generate(entry) {
		try {
			const pages = await entry.template.generateMapEntry(entry, this.build.dryRun);
			this.writeCount += pages.length;
			return pages;
		} catch (error) {
			const outputs = entry._pages.map((page) => page.outputPath).join('\", \"');
			throw new TemplateError(`Having trouble writing to "${outputs}" from "${entry.inputPath}"`, error);
		}
	}

	async #render(paths) {
		const { templateConfig, extensionMap } = this.build;
		const inputs = paths.filter((path) => extensionMap.hasEngine(path));
		const changed = this.#changedInputs(inputs);
		const entries = await Promise.all(inputs.map((path) => this.#entry(path, changed)));
		const graph = new TemplateDepGraph(entries, templateConfig.userConfig.getCollections());
		if (changed) {
			const { write, content } = graph.select(changed, templateConfig.usesGraph);
			for (const { template, inputPath } of entries) {
				if (write.has(inputPath)) {
					if (!changed.has(inputPath)) template.resetCaches({ render: true });
				} else {
					template.renderMode = content.has(inputPath) ? "content" : "skip";
					this.skippedCount++;
				}
			}
		}

		const map = new TemplateMap(entries, templateConfig.userConfig);
		await map.cache(graph);
		const pages = await Promise.all(entries.map((entry) => this.#generate(entry)));
		return { graph, pages: pages.flat() };
	}

	async write() {
		const paths = await this.files.getFiles();
		const [passthroughCopy, { graph, pages }] = await Promise.all([
			this.files.passthrough.copyAll(),
			this.#render(paths),
		]);
		this.build.templateConfig.usesGraph = graph;
		this.copyCount = passthroughCopy.size;
		return { passthroughCopy, templates: pages };
	}

	getMetadata() {
		return {
			copyCount: this.copyCount,
			skipCount: this.skippedCount,
			writeCount: this.writeCount,
		};
	}
}
