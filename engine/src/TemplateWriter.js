import { TemplatePath } from "@11ty/eleventy-utils";

import Template from "./Template.js";
import TemplateMap from "./TemplateMap.js";
import BaseError from "./Errors/BaseError.js";
import ErrorUtil from "./Errors/ErrorUtil.js";
import { createDebug } from "./Util/DebugLogUtil.js";

const debug = createDebug("TemplateWriter");

class TemplateError extends BaseError {}

class TemplateWriter {
	#incrementalFiles;
	#templates;
	writeCount = 0;
	skippedCount = 0;

	constructor({ templateConfig, extensionMap, dryRun, incrementalFiles, templateData, templates }, files) {
		this.templateConfig = templateConfig;
		this.config = templateConfig.getConfig();
		this.extensionMap = extensionMap;
		this.isDryRun = dryRun;
		this.#incrementalFiles = incrementalFiles;
		this.files = files;
		this.templateData = templateData;
		this.#templates = templates;
		this.logger = templateConfig.userConfig.logger;
	}

	createTemplate(path) {
		let tmpl = this.#templates?.get(path);
		let wasCached = false;

		if (tmpl) {
			wasCached = true;
			tmpl.reset();
			tmpl.resetCachedTemplate({
				templateData: this.templateData,
				extensionMap: this.extensionMap,
				eleventyConfig: this.templateConfig,
			});
		} else {
			tmpl = new Template(path, this.templateData, this.extensionMap, this.templateConfig);
			tmpl.logger = this.logger;
			this.#templates?.set(path, tmpl);
		}

		tmpl.setTransforms(this.config.transforms);

		return {
			template: tmpl,
			wasCached,
		};
	}

	// incrementalFileShape is `template` or `copy` (for passthrough file copy)
	async #addToTemplateMapIncrementalBuild(incrementalFileShapes, paths) {
		const templates = paths.map((path) => this.createTemplate(path).template);
		const isRelevant = (template) => this.#incrementalFiles.some((file) =>
			template.isFileRelevantToThisTemplate(file, {
				isFullTemplate: incrementalFileShapes[file] === "template",
			}),
		);

		// Invalidate reads using the old graph, before rebuilding the data cascade.
		const invalidated = new Set(templates.filter(isRelevant));
		for (const template of invalidated) template.resetCaches();
		await Promise.all(templates.map((template) => this.templateMap.add(template)));

		// Delete incremental file from the dependency graph so we get fresh entries!
		for (let p of this.#incrementalFiles) {
			this.config.uses.resetNode(p);
		}

		// write new template relationships to the global dependency graph for next time
		this.templateMap.addAllToGlobalDependencyGraph();

		// Re-evaluate after a changed template has joined or left a collection.
		const affected = new Set(templates.filter(isRelevant));
		const consumers = Array.from(affected, (template) => template.inputPath)
			.filter((path) => !this.#incrementalFiles.includes(path));
		const dependencies = new Set(
			this.config.uses.getTemplatesRelevantToTemplateList(consumers)
				.map((path) => TemplatePath.addLeadingDotSlash(path)),
		);

		for (const template of templates) {
			if (affected.has(template)) {
				if (!invalidated.has(template)) template.resetCaches({ render: true });
				continue;
			}
			// Unchanged dependencies can supply content without writing another file.
			const needsContent = dependencies.has(template.inputPath) ||
				this.config.uses.areFilesUsedBy(this.#incrementalFiles, template.inputPath);
			template.renderMode = needsContent ? "content" : "skip";
			this.skippedCount++;
		}
	}

	async #addToTemplateMapFullBuild(paths) {
		if (this.#incrementalFiles?.length > 0) {
			throw new Error("Internal error: improper mixing of full build and incremental builds.");
		}

		let promises = [];
		for (let path of paths) {
			let { template: tmpl, wasCached } = this.createTemplate(path);
			if (wasCached) {
				tmpl.resetCaches();
			}

			// IMPORTANT: This is where the data is first generated for the template
			promises.push(this.templateMap.add(tmpl));
		}

		await Promise.all(promises);

		// write new template relationships to the global dependency graph for next time
		this.templateMap.addAllToGlobalDependencyGraph();
	}

	async #addToTemplateMap(paths) {
		const incrementalFileShapes = this.files.getIncrementalFileShapes(paths, this.#incrementalFiles);

		// Filter out passthrough copy files
		paths = paths.filter((path) => {
			if (!this.extensionMap.hasEngine(path)) {
				return false;
			}

			if (incrementalFileShapes[path] === "copy") {
				this.skippedCount++;
				// Filters out templates if the incremental file is a passthrough copy file
				return false;
			}

			return true;
		});

		if (this.#incrementalFiles?.length > 0) {
			await this.#addToTemplateMapIncrementalBuild(incrementalFileShapes, paths);
		} else {
			await this.#addToTemplateMapFullBuild(paths);
		}
	}

	async createTemplateMap(paths) {
		this.templateMap = new TemplateMap(this.templateConfig);

		await this.#addToTemplateMap(paths);
		await this.templateMap.cache();

		// Return is used by tests
		return this.templateMap;
	}

	async #generateTemplate(mapEntry) {
		const pages = await mapEntry.template.generateMapEntry(mapEntry, this.isDryRun);
		this.writeCount += pages.length;
		return pages;
	}

	async generateTemplates(paths) {
		let promises = [];
		// TODO optimize await here
		await this.createTemplateMap(paths);
		debug("Template map created.");

		let usedTemplateContentTooEarlyMap = [];
		for (let mapEntry of this.templateMap.getMap()) {
			promises.push(
				this.#generateTemplate(mapEntry).catch(function (e) {
					// Premature templateContent in layout render, this also happens in
					// TemplateMap.populateContentDataInMap for non-layout content
					if (ErrorUtil.isPrematureTemplateContentError(e)) {
						usedTemplateContentTooEarlyMap.push(mapEntry);
					} else {
						let outputPaths = `"${mapEntry._pages.map((page) => page.outputPath).join(`", "`)}"`;
						return Promise.reject(
							new TemplateError(
								`Having trouble writing to ${outputPaths} from "${mapEntry.inputPath}"`,
								e,
							),
						);
					}
				}),
			);
		}

		for (let mapEntry of usedTemplateContentTooEarlyMap) {
			promises.push(
				this.#generateTemplate(mapEntry).catch(function (e) {
					return Promise.reject(
						new TemplateError(
							`Having trouble writing pages from "${mapEntry.inputPath}" (second pass)`,
							e,
						),
					);
				}),
			);
		}

		return promises;
	}

	async write() {
		const paths = await this.files.getFiles();
		const pages = this.generateTemplates(paths).then((pending) => Promise.all(pending));
		const copies = this.files.passthroughManager.copyAll(paths, pages);
		const [passthroughCopy, templates] = await Promise.all([copies, pages]);
		return { passthroughCopy, templates: templates.flat().filter(Boolean) };
	}

	getMetadata() {
		return {
			...this.files.passthroughManager.getMetadata(),
			skipCount: this.skippedCount,
			writeCount: this.writeCount,
		};
	}
}

export default TemplateWriter;
