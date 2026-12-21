import Template from "./Template.js";
import TemplateMap from "./TemplateMap.js";
import { BuildError } from "./Errors.js";
import { TemplateDepGraph } from "./Util/TemplateDepGraph.js";

class TemplateError extends BuildError {}

export default class TemplateWriter {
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
			return await entry.template.generateMapEntry(entry, this.build.dryRun);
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
		let skipCount = 0;
		if (changed) {
			const write = graph.select(changed, config.usesGraph);
			for (const { template, inputPath, data } of entries) {
				if (write.has(inputPath)) continue;
				// A newly edited consumer can request any member's body, even if it
				// didn't use that collection last time. Skip layouts and disk writes.
				const member = data.eleventyExcludeFromCollections !== true && !template.templateRender.compiler;
				template.renderMode = member ? "content" : "skip";
				skipCount++;
			}
		}

		const map = new TemplateMap(entries, config, this.build.trackCollections ? graph : null);
		await map.cache(graph);
		const counts = await Promise.all(entries.map((entry) => this.#generate(entry)));
		return { graph, skipCount, writeCount: counts.reduce((sum, count) => sum + count, 0) };
	}

	async write() {
		const paths = await this.files.getFiles();
		const [copies, { graph, writeCount, skipCount }] = await Promise.all([
			this.files.passthrough.copyAll(this.build.incrementalFiles, this.build.dryRun),
			this.#render(paths),
		]);
		if (this.build.trackCollections) this.build.config.usesGraph = graph;
		return { copies, writeCount, skipCount };
	}
}
