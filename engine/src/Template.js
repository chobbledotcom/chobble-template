import { statSync } from "node:fs";

import { Merge, isPlainObject } from "@11ty/eleventy-utils";

import chalk from "./Adapters/Packages/chalk.js";
import { createDebug } from "./Util/DebugLogUtil.js";
import { getCreatedTimestamp, getUpdatedTimestamp } from "./Util/Git.js";
import TemplateContent from "./TemplateContent.js";
import { defaultPermalink, outputLocations } from "./TemplatePermalink.js";
import TemplateLayout from "./TemplateLayout.js";
import TemplateFileSlug from "./TemplateFileSlug.js";
import ComputedData from "./Data/ComputedData.js";
import { paginate } from "./Plugins/Pagination.js";
import TemplateContentPrematureUseError from "./Errors/TemplateContentPrematureUseError.js";
import TemplateContentUnrenderedTemplateError from "./Errors/TemplateContentUnrenderedTemplateError.js";
import BaseError from "./Errors/BaseError.js";
import { fromISOtoDateUTC } from "./Util/DateParse.js";
import ReservedData from "./Util/ReservedData.js";
import TransformsUtil from "./Util/TransformsUtil.js";
import { FileSystemUtilities } from "./Util/FileSystemUtilities.js";

const debug = createDebug("Template");

class Template extends TemplateContent {
	#logger;
	#fsManager;
	#stats;
	#dataCache;

	#cacheRenderedPromise;

	constructor(templatePath, templateData, extensionMap, config) {
		super(templatePath, config);

		this.extensionMap = extensionMap;
		this.templateData = templateData;
		this.#initFileSlug();
		this.reset();
	}

	#initFileSlug() {
		this.fileSlug = new TemplateFileSlug(this.inputPath, this.extensionMap, this.eleventyConfig);
		this.fileSlugStr = this.fileSlug.getSlug();
		this.filePathStem = this.fileSlug.getFullPathWithoutExtension();
	}

	/* mimic constructor arg order */
	resetCachedTemplate({ templateData, extensionMap, eleventyConfig }) {
		super.resetCachedTemplate({ eleventyConfig });
		this.templateData = templateData;
		this.extensionMap = extensionMap;
		// this.#fsManager = undefined;
		this.#initFileSlug();
	}

	get fsManager() {
		if (!this.#fsManager) {
			this.#fsManager = new FileSystemUtilities(this.eleventyConfig);
		}
		return this.#fsManager;
	}

	get logger() {
		if (!this.#logger) {
			throw new Error("Internal error: missing ConsoleLogger instance.");
		}
		return this.#logger;
	}

	/* Setter for Logger */
	set logger(logger) {
		this.#logger = logger;
	}

	reset() {
		// Incremental builds can request just the content of a dependency, or skip it entirely.
		this.renderMode = "write";
		this.#dataCache = undefined;

		this.renderCount = 0;
	}

	resetCaches(types) {
		types = this.getResetTypes(types);

		super.resetCaches(types);

		if (types.render) {
			this.#cacheRenderedPromise = undefined;
		}
	}

	templateUsesLayouts(pageData) {
		return this.templateRender.useLayouts && Boolean(pageData[this.config.keys.layout]);
	}

	getLayout(layoutKey) {
		// already cached downstream in TemplateLayout -> TemplateCache
		try {
			return TemplateLayout.getTemplate(layoutKey, this.eleventyConfig, this.extensionMap);
		} catch (e) {
			throw new BaseError(
				`Problem creating an Eleventy Layout for the "${this.inputPath}" template file.`,
				e,
			);
		}
	}

	async #outputLocations(data) {
		let permalink = data.permalink;
		if (permalink == null || permalink === "") {
			permalink = defaultPermalink(
				this.fileSlug.parsed.dir,
				this.fileSlug.filenameNoExt,
				data.pagination?.pageNumber,
				this.templateRender.outputFileExtension,
			);
		} else {
			permalink = await this.renderPermalink(permalink, data);
		}
		return outputLocations(permalink, this.outputDir);
	}

	async #getData() {
		const localData = await this.templateData.getTemplateDirectoryData(this.inputPath);
		const globalData = await this.templateData.getGlobalData();
		const { data: frontMatterData } = await this.read();

		let mergedLayoutData = {};
		if (this.templateRender.useLayouts) {
			let layoutKey =
				frontMatterData[this.config.keys.layout] ||
				localData[this.config.keys.layout] ||
				globalData[this.config.keys.layout];

			// Layout front matter data
			if (layoutKey) {
				let layout = this.getLayout(layoutKey);

				mergedLayoutData = await layout.getData();
			}
		}

		try {
			let mergedData = Merge({}, globalData, mergedLayoutData, localData, frontMatterData);

			ReservedData.checkSubset(mergedData);

			let pageData = await this.getPageData(mergedData);

			Merge(mergedData, { page: pageData });

			return mergedData;
		} catch (e) {
			// if ReservedDataError, defer to that (from ReservedData.checkSubset above)
			if (!ReservedData.isReservedDataError(e) && ReservedData.isFrozenError(e)) {
				throw ReservedData.getError({ cause: e });
			}
			throw e;
		}
	}

	async getData() {
		if (!this.#dataCache) {
			// @cachedproperty
			this.#dataCache = this.#getData();
		}

		return this.#dataCache;
	}

	async getPageData(data) {
		let page = {
			// Make sure to keep these keys synchronized in src/Util/ReservedData.js
			inputPath: this.inputPath,
			fileSlug: this.fileSlugStr,
			filePathStem: this.filePathStem,
			outputFileExtension: this.templateRender.outputFileExtension,
			templateSyntax: this.templateRender.getEnginesList(data[this.config.keys.engineOverride]),
		};

		let newDate = await this.getMappedDate(data?.date);
		// Skip date assignment if custom date is falsy.
		if (newDate) {
			page.date = newDate;
		}

		return page;
	}

	// This is the primary render mechanism, called via TemplateMap->populateContentDataInMap
	async renderPageEntryWithoutLayout(pageEntry) {
		// @cachedproperty
		if (!this.#cacheRenderedPromise) {
			this.#cacheRenderedPromise = this.render(pageEntry.rawInput, pageEntry.data);
			this.renderCount++;
		}

		return this.#cacheRenderedPromise;
	}

	setTransforms(transforms) {
		if (!isPlainObject(transforms)) {
			throw new Error("Object expected in setTransforms");
		}
		this.transforms = transforms;
	}

	async runTransforms(str, pageEntry) {
		return TransformsUtil.runAll(str, pageEntry.data.page, this.transforms, {
			logger: this.logger,
		});
	}

	async #renderComputedUnit(entry, data) {
		if (typeof entry === "string") {
			return this.renderComputedData(entry, data);
		}

		if (isPlainObject(entry)) {
			for (let key in entry) {
				entry[key] = await this.#renderComputedUnit(entry[key], data);
			}
		}

		if (Array.isArray(entry)) {
			for (let j = 0, k = entry.length; j < k; j++) {
				entry[j] = await this.#renderComputedUnit(entry[j], data);
			}
		}

		return entry;
	}

	_addComputedEntry(computedData, obj, parentKey, declaredDependencies) {
		// this check must come before isPlainObject
		if (typeof obj === "function") {
			computedData.add(parentKey, obj, declaredDependencies);
		} else if (Array.isArray(obj) || typeof obj === "string") {
			// Arrays are treated as one entry in the dependency graph now, Issue #3728
			computedData.addTemplateString(
				parentKey,
				async function (innerData) {
					return this.tmpl.#renderComputedUnit(obj, innerData);
				},
				declaredDependencies,
				this.getParseForSymbolsFunction(obj),
				this,
			);
		} else if (isPlainObject(obj)) {
			// Arrays used to be computed here
			for (let key in obj) {
				let keys = [];
				if (parentKey) {
					keys.push(parentKey);
				}
				keys.push(key);
				this._addComputedEntry(computedData, obj[key], keys.join("."), declaredDependencies);
			}
		} else {
			// Numbers, booleans, etc
			computedData.add(parentKey, obj, declaredDependencies);
		}
	}

	async addComputedData(data) {
		const computedData = data.eleventyComputed;
		if (isPlainObject(computedData)) {
			this.computedData = new ComputedData(this.config);

			// Both fields must describe the same render, even for a function-valued permalink.
			let locations;
			const resolve = () => (locations ??= this.#outputLocations(data));
			const dependencies = computedData.permalink === undefined ? [] : ["permalink"];
			this.computedData.add("page.url", async () => (await resolve()).url, dependencies, false);
			this.computedData.add("page.outputPath", async () => (await resolve()).outputPath, dependencies, false);

			ReservedData.checkSubset(computedData);

			// actually add the computed data
			this._addComputedEntry(this.computedData, computedData);

			// limited run of computed data—save the stuff that relies on collections for later.
			debug("First round of computed data for %o", this.inputPath);
			await this.computedData.setupData(data, function (entry) {
				return !this.isUsesStartsWith(entry, "collections.");
			});
		} else {
			Object.assign(data.page, await this.#outputLocations(data));
		}
	}

	// Computed data consuming collections!
	async resolveRemainingComputedData(data) {
		// If it doesn’t exist, computed data is not used for this template
		if (this.computedData) {
			debug("Second round of computed data for %o", this.inputPath);
			return this.computedData.processRemainingData(data);
		}
	}

	static augmentWithTemplateContentProperty(obj) {
		return Object.defineProperties(obj, {
			needsCheck: {
				enumerable: false,
				writable: true,
				value: true,
			},
			_templateContent: {
				enumerable: false,
				writable: true,
				value: undefined,
			},
			templateContent: {
				enumerable: true,
				set(content) {
					if (content === undefined) {
						this.needsCheck = false;
					}
					this._templateContent = content;
				},
				get() {
					if (this.needsCheck && this._templateContent === undefined) {
						if (this.template.renderMode !== "skip") {
							// should at least warn here
							throw new TemplateContentPrematureUseError(
								`Tried to use templateContent too early on ${this.inputPath}${
									this.pageNumber ? ` (page ${this.pageNumber})` : ""
								}`,
							);
						} else {
							throw new TemplateContentUnrenderedTemplateError(
								`Tried to use templateContent on unrendered template: ${
									this.inputPath
								}${this.pageNumber ? ` (page ${this.pageNumber})` : ""}`,
							);
						}
					}
					return this._templateContent;
				},
			},
			// Alias for templateContent for consistency
			content: {
				enumerable: true,
				get() {
					return this.templateContent;
				},
				set() {
					throw new Error("Setter not available for `content`. Use `templateContent` instead.");
				},
			},
		});
	}

	async getTemplates(data) {
		const rawInput = await this.getPreRender();
		data.page.rawInput = rawInput;
		const variants = "pagination" in data ? paginate(data, this.config, this.inputPath) : [data];
		const pages = [];
		for (const variant of variants) {
			const template = variant === data ? this : this.#pageTemplate();
			await template.addComputedData(variant);
			const { page } = variant;
			pages.push(Template.augmentWithTemplateContentProperty({
				template,
				rawInput,
				pageNumber: variant.pagination?.pageNumber,
				data: variant,
				page,
				inputPath: this.inputPath,
				fileSlug: this.fileSlugStr,
				filePathStem: this.filePathStem,
				date: page.date,
				outputPath: page.outputPath,
				url: page.url,
			}));
		}
		return pages;
	}

	// Each paginated result needs independent computed data and rendered content.
	#pageTemplate() {
		const template = new Template(this.inputPath, this.templateData, this.extensionMap, this.eleventyConfig);
		template.logger = this.logger;
		template.transforms = this.transforms;
		template.renderMode = this.renderMode;
		return template;
	}

	_write({ url, outputPath, rawInput }, finalContent) {
		if (this.logger.isLoggingEnabled()) {
			const engineList = this.templateRender.getReadableEnginesListDifferingFromFileExtension();
			const suffix = engineList ? ` (${engineList})` : "";
			this.logger.log(`Writing ${outputPath} ${chalk.gray(`from ${this.inputPath}${suffix}`)}`);
		}

		let templateBenchmarkDir = this.bench.get("Template make parent directory");
		templateBenchmarkDir.before();

		this.fsManager.createDirectoryForFileSync(outputPath);

		templateBenchmarkDir.after();

		if (!Buffer.isBuffer(finalContent) && typeof finalContent !== "string") {
			throw new Error(
				`The return value from the render function for the ${this.templateRender.extension} template was not a String or Buffer. Received ${finalContent}`,
			);
		}

		let templateBenchmark = this.bench.get("Template Write");
		templateBenchmark.before();

		this.fsManager.writeFileSync(outputPath, finalContent);

		templateBenchmark.after();
		debug(`${outputPath} written.`);

		return {
			inputPath: this.inputPath,
			outputPath,
			url,
			content: finalContent,
			rawInput,
		};
	}

	async renderPageEntry(pageEntry) {
		let content = pageEntry.templateContent;
		if (this.templateUsesLayouts(pageEntry.data)) {
			const layout = this.getLayout(pageEntry.data[this.config.keys.layout]);
			content = await layout.renderLayoutPageEntry(pageEntry);
		}
		return this.runTransforms(content, pageEntry);
	}

	async generateMapEntry(mapEntry, dryRun) {
		const results = [];
		if (this.renderMode !== "write") return results;

		for (const page of mapEntry._pages) {
			// Collection-only content was already rendered by TemplateMap.
			if (page.outputPath === false) continue;
			const content = await page.template.renderPageEntry(page);
			if (!dryRun && content !== undefined) results.push(this._write(page, content));
		}
		return results;
	}

	getInputFileStat() {
		// @cachedproperty
		if (!this.#stats) {
			this.#stats = statSync(this.inputPath);
		}

		return this.#stats;
	}

	async _getDateInstance(key = "birthtimeMs") {
		let stat = this.getInputFileStat();

		// Issue 1823: https://github.com/11ty/eleventy/issues/1823
		// return current Date in a Lambda
		// otherwise ctime would be "1980-01-01T00:00:00.000Z"
		// otherwise birthtime would be "1970-01-01T00:00:00.000Z"
		if (stat.birthtimeMs === 0) {
			return new Date();
		}

		let newDate = new Date(stat[key]);

		debug(
			"Template date: using file’s %o for %o of %o (from %o)",
			key,
			this.inputPath,
			newDate,
			stat.birthtimeMs,
		);

		return newDate;
	}

	async getMappedDate(dateValue) {
		if (dateValue) {
			debug("getMappedDate: using a date in the data for %o of %o", this.inputPath, dateValue);
			if (dateValue?.constructor?.name === "DateTime") {
				// a luxon instance
				debug("getMappedDate: found DateTime instance: %o", dateValue);
				return dateValue.toJSDate();
			}

			if (dateValue instanceof Date) {
				// YAML does its own date parsing
				debug("getMappedDate: found Date instance (maybe from YAML): %o", dateValue);
				return dateValue;
			}

			if (typeof dateValue !== "string") {
				throw new Error(
					`Data cascade value for \`date\` (${dateValue}) is invalid for ${this.inputPath}. Expected a JavaScript Date instance, luxon DateTime instance, or String value.`,
				);
			}

			const mode = dateValue.toLowerCase();
			if (mode === "git last modified" || mode === "git created") {
				const getTimestamp = mode === "git created" ? getCreatedTimestamp : getUpdatedTimestamp;
				const timestamp = await getTimestamp(this.inputPath);
				// Files not yet in git use the build time.
				return timestamp ? new Date(timestamp) : new Date();
			}
			if (mode === "last modified") {
				return this._getDateInstance("ctimeMs");
			}
			if (mode === "created") {
				return this._getDateInstance("birthtimeMs");
			}

			// try to parse with Luxon
			return fromISOtoDateUTC(dateValue, this.inputPath);
		}

		// No Date supplied in the Data Cascade, try to find the date in the file name
		let filepathRegex = this.inputPath.match(/(\d{4}-\d{2}-\d{2})/);
		if (filepathRegex !== null) {
			// if multiple are found in the path, use the first one for the date
			let dateObj = fromISOtoDateUTC(filepathRegex[1], this.inputPath);
			debug(
				"getMappedDate: using filename regex time for %o of %o: %o",
				this.inputPath,
				filepathRegex[1],
				dateObj,
			);
			return dateObj;
		}

		return this._getDateInstance("birthtimeMs");
	}
}

export default Template;
