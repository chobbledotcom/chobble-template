import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import Liquid from "./Engines/Liquid.js";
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

	async #stylesheet() {
		const { inputPath, outputPath, compile } = this.build.config.stylesheet;
		try {
			const css = await compile(readFileSync(inputPath, "utf8"), inputPath);
			if (this.build.dryRun) return 0;
			mkdirSync(dirname(outputPath), { recursive: true });
			writeFileSync(outputPath, css);
			return 1;
		} catch (error) {
			throw new TemplateError(`Having trouble building stylesheet ${inputPath}`, error);
		}
	}

	async #entry(inputPath, renderers) {
		const template = new Template(inputPath, renderers);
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
		const { config, incrementalFiles } = this.build;
		if (config.stylesheet && incrementalFiles.length && incrementalFiles.every((file) => file.endsWith(".scss"))) {
			return { graph: config.usesGraph, skipCount: paths.length, writeCount: await this.#stylesheet() };
		}

		const renderers = { config, liquid: new Liquid(config), layouts: new Map() };
		const entries = await Promise.all(paths.map((path) => this.#entry(path, renderers)));
		const graph = new TemplateDepGraph(entries, config.collections);
		const map = new TemplateMap(entries, config, this.build.trackCollections ? graph : null);
		// Deletions, sidecars and other untracked inputs need a full render.
		const incremental = incrementalFiles.length && incrementalFiles.every((file) => map.inputPathMap.has(file));
		let skipCount = 0;
		if (incremental) {
			const write = graph.select(incrementalFiles, config.usesGraph);
			for (const { template, inputPath, data } of entries) {
				if (write.has(inputPath)) continue;
				// A newly edited consumer can request any member's body, even if it
				// didn't use that collection last time. Skip layouts and disk writes.
				const member = data.eleventyExcludeFromCollections !== true;
				template.renderMode = member ? "content" : "skip";
				skipCount++;
			}
		}

		await map.cache(graph);
		const styles = config.stylesheet && !incremental ? await this.#stylesheet() : 0;
		const counts = await Promise.all(entries.map((entry) => this.#generate(entry)));
		return { graph, skipCount, writeCount: counts.reduce((sum, count) => sum + count, styles) };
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
