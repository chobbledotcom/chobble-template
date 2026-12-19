import { TemplatePath } from "@11ty/eleventy-utils";

import Template from "./Template.js";
import TemplateMap from "./TemplateMap.js";
import BaseError from "./Errors/BaseError.js";
import ErrorUtil from "./Errors/ErrorUtil.js";
import { createDebug } from "./Util/DebugLogUtil.js";

const debug = createDebug("TemplateWriter");

class TemplateWriterMissingConfigArgError extends BaseError {}
class PassthroughCopyError extends BaseError {}
class TemplateError extends BaseError {}

class TemplateWriter {
	#eleventyFiles;
	#passthroughManager;
	#errorHandler;
	#logger;
	#extensionMap;
	#incrementalFiles = [];

	constructor(templateData, templateConfig) {
		if (!templateConfig) {
			throw new TemplateWriterMissingConfigArgError("Missing config argument.");
		}
		this.templateConfig = templateConfig;
		this.config = templateConfig.getConfig();
		this.templateData = templateData;
		this.isDryRun = false;
		this.writeCount = 0;
		this.renderCount = 0;
		this.skippedCount = 0;

		this._templatePathCache = new Map();
	}

	/* Getter for error handler */
	get errorHandler() {
		if (!this.#errorHandler) {
			throw new Error("Internal error: missing ErrorHandler instance.");
		}

		return this.#errorHandler;
	}

	get logger() {
		if (!this.#logger) {
			throw new Error("Internal error: missing ConsoleLogger instance.");
		}

		return this.#logger;
	}

	set logger(logger) {
		this.#logger = logger;
	}

	/* For testing */
	overrideConfig(config) {
		this.config = config;
	}

	restart() {
		this.writeCount = 0;
		this.renderCount = 0;
		this.skippedCount = 0;
	}

	set extensionMap(extensionMap) {
		this.#extensionMap = extensionMap;
	}

	get extensionMap() {
		if (!this.#extensionMap) {
			throw new Error("Internal error: missing `extensionMap` in TemplateWriter.");
		}
		return this.#extensionMap;
	}

	setPassthroughManager(mgr) {
		this.#passthroughManager = mgr;
	}

	setEleventyFiles(eleventyFiles) {
		this.#eleventyFiles = eleventyFiles;
	}

	createTemplate(path) {
		let tmpl = this._templatePathCache.get(path);
		let wasCached = false;

		if (tmpl) {
			wasCached = true;
			tmpl.reset();
			// Update config for https://github.com/11ty/eleventy/issues/3468
			// TODO reset other constructor things here like inputDir/outputDir
			tmpl.resetCachedTemplate({
				templateData: this.templateData,
				extensionMap: this.extensionMap,
				eleventyConfig: this.templateConfig,
			});
		} else {
			tmpl = new Template(path, this.templateData, this.extensionMap, this.templateConfig);
			tmpl.logger = this.logger;
			this._templatePathCache.set(path, tmpl);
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
		const incrementalFileShapes = this.#eleventyFiles.getIncrementalFileShapes(paths, this.#incrementalFiles);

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
		for (const page of mapEntry._pages) this.renderCount += page.template.renderCount;
		this.writeCount += pages.length;
		return pages;
	}

	async writePassthroughCopy(templateExtensionPaths) {
		if (!this.#passthroughManager) {
			throw new Error("Internal error: Missing `passthroughManager` instance.");
		}

		return this.#passthroughManager.copyAll(templateExtensionPaths).catch((e) => {
			this.errorHandler.warn(e, "Error with passthrough copy");
			return Promise.reject(new PassthroughCopyError("Having trouble copying", e));
		});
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
		let paths = await this.#eleventyFiles.getFiles();

		// This must happen before writePassthroughCopy
		this.templateConfig.userConfig.emit("buildawesome#beforerender");

		let aggregatePassthroughCopyPromise = this.writePassthroughCopy(paths);

		let templatesPromise = Promise.all(await this.generateTemplates(paths)).then((results) => {
			this.templateConfig.userConfig.emit("buildawesome#render");

			return results;
		});

		return Promise.all([aggregatePassthroughCopyPromise, templatesPromise]).then(
			async ([passthroughCopyResults, templateResults]) => {
				return {
					passthroughCopy: passthroughCopyResults,
					// New in 3.0: flatten and filter out falsy templates
					templates: templateResults.flat().filter(Boolean),
				};
			},
			(e) => {
				return Promise.reject(e);
			},
		);
	}

	setDryRun(isDryRun) {
		this.isDryRun = Boolean(isDryRun);
	}

	setIncrementalFiles(files = []) {
		this.#incrementalFiles = files;
		this.#passthroughManager?.setIncrementalFiles(files);
	}
	resetIncremental() {
		this.#incrementalFiles = [];
		this.#passthroughManager?.resetIncremental();
	}

	getMetadata() {
		return {
			// copyCount, copySize
			...(this.#passthroughManager?.getMetadata() || {}),
			skipCount: this.skippedCount,
			writeCount: this.writeCount,
			renderCount: this.renderCount,
		};
	}

	get caches() {
		return ["_templatePathCache"];
	}
}

export default TemplateWriter;
