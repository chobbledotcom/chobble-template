import Template from "./Template.js";
import TemplateMap from "./TemplateMap.js";
import { BuildError } from "./Errors.js";
import { TemplateDepGraph } from "./Util/TemplateDepGraph.js";

class TemplateError extends BuildError {}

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

	async #entry(inputPath) {
		const template = new Template(inputPath, this.build.extensionMap);
		const data = await template.getData(this.build.templateData);
		return { inputPath, template, data };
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
		const { config, extensionMap } = this.build;
		const inputs = paths.filter((path) => extensionMap.hasEngine(path));
		const changed = this.#changedInputs(inputs);
		const entries = await Promise.all(inputs.map((path) => this.#entry(path)));
		const graph = new TemplateDepGraph(entries, config.collections);
		if (changed) {
			const write = graph.select(changed, config.usesGraph);
			for (const { template, inputPath, data } of entries) {
				if (write.has(inputPath)) continue;
				// A newly edited consumer can request any member's body, even if it
				// didn't use that collection last time. Skip layouts and disk writes.
				const member = data.eleventyExcludeFromCollections !== true && !template.templateRender.compiler;
				template.renderMode = member ? "content" : "skip";
				this.skippedCount++;
			}
		}

		const map = new TemplateMap(entries, config, this.build.trackCollections ? graph : null);
		await map.cache(graph);
		const pages = await Promise.all(entries.map((entry) => this.#generate(entry)));
		return { graph, pages: pages.flat() };
	}

	async write() {
		const paths = await this.files.getFiles();
		const [passthroughCopy, { graph, pages }] = await Promise.all([
			this.files.passthrough.copyAll(this.build.incrementalFiles, this.build.dryRun),
			this.#render(paths),
		]);
		this.build.config.usesGraph = graph;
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
