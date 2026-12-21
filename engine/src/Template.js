import { mkdirSync, statSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";

import { isPlainObject, mergeData } from "./Data/Merge.js";

import kleur from "kleur";
import { createDebug } from "./Util/DebugLogUtil.js";
import { getCreatedTimestamp, getUpdatedTimestamp } from "./Util/Git.js";
import TemplateContent from "./TemplateContent.js";
import { defaultPermalink, outputLocations } from "./TemplatePermalink.js";
import TemplateLayout from "./TemplateLayout.js";
import { templateFileInfo } from "./TemplateFileSlug.js";
import ComputedData from "./Data/ComputedData.js";
import { paginate } from "./Pagination.js";
import { BuildError, TemplateContentPrematureUseError } from "./Errors.js";
import { fromISOtoDateUTC } from "./Util/DateParse.js";
import ReservedData from "./Util/ReservedData.js";
import { runTransforms } from "./Util/TransformsUtil.js";

const debug = createDebug("Template");

class TemplateContentUnrenderedTemplateError extends BuildError {}

class Template extends TemplateContent {
	renderMode = "write";

	constructor(inputPath, extensionMap) {
		super(inputPath, extensionMap);
		this.file = templateFileInfo(inputPath, extensionMap);
		this.logger = this.config.logger;
	}

	getLayout(layoutKey) {
		try {
			return TemplateLayout.getTemplate(layoutKey, this.extensionMap);
		} catch (e) {
			throw new BuildError(
				`Problem creating an Eleventy Layout for the "${this.inputPath}" template file.`,
				e,
			);
		}
	}

	async #outputLocations(data) {
		let permalink = data.permalink;
		if (permalink == null || permalink === "") {
			permalink = defaultPermalink(
				this.file.dir,
				this.file.name,
				data.pagination?.pageNumber,
				this.templateRender.outputFileExtension,
			);
		} else {
			permalink = await this.renderPermalink(permalink, data);
		}
		return outputLocations(permalink, this.config.directories.output);
	}

	async getData(templateData) {
		const localData = await templateData.getTemplateDirectoryData(this.inputPath);
		const globalData = await templateData.getGlobalData();
		const { data: frontMatterData, content } = this.read();
		const layout = this.templateRender.useLayouts && (frontMatterData.layout || localData.layout || globalData.layout);
		const mergedLayoutData = layout ? this.getLayout(layout).getData() : {};

		try {
			const mergedData = mergeData({}, globalData, mergedLayoutData, localData, frontMatterData);

			ReservedData.checkSubset(mergedData);

			mergeData(mergedData, { page: {
				inputPath: this.inputPath,
				fileSlug: this.file.fileSlug,
				filePathStem: this.file.filePathStem,
				outputFileExtension: this.templateRender.outputFileExtension,
				templateSyntax: this.templateRender.getEnginesList(mergedData.templateEngineOverride),
				date: await this.getMappedDate(mergedData.date),
				rawInput: content,
			} });

			return mergedData;
		} catch (e) {
			// if ReservedDataError, defer to that (from ReservedData.checkSubset above)
			if (!ReservedData.isReservedDataError(e) && ReservedData.isFrozenError(e)) {
				throw ReservedData.getError({ cause: e });
			}
			throw e;
		}
	}

	// Resolve nested strings into fresh values: pagination variants share the
	// original computed definitions, including arrays and their object elements.
	async #renderValue(value, data) {
		if (typeof value === "string") return this.render(value, data, true);
		if (Array.isArray(value)) {
			return Promise.all(value.map((item) => this.#renderValue(item, data)));
		}
		if (isPlainObject(value)) {
			const result = {};
			for (const [key, item] of Object.entries(value)) result[key] = await this.#renderValue(item, data);
			return result;
		}
		return value;
	}

	#symbols(value) {
		if (typeof value === "string") return this.extensionMap.liquid.parseForSymbols(value);
		if (Array.isArray(value)) return value.flatMap((item) => this.#symbols(item));
		if (isPlainObject(value)) return this.#symbols(Object.values(value));
		return [];
	}

	#addFields(computed, fields, prefix = "") {
		for (const [name, value] of Object.entries(fields)) {
			const key = prefix + name;
			if (isPlainObject(value)) {
				this.#addFields(computed, value, `${key}.`);
			} else if (typeof value === "string" || Array.isArray(value)) {
				computed.add(key, (data) => this.#renderValue(value, data), this.#symbols(value));
			} else {
				computed.add(key, value);
			}
		}
	}

	async #compute(data, deferred) {
		const fields = data.eleventyComputed;
		if (!isPlainObject(fields)) {
			Object.assign(data.page, await this.#outputLocations(data));
			return;
		}

		ReservedData.checkSubset(fields);
		const computed = new ComputedData();
		// A function-valued permalink must run only once for both fields.
		let locations;
		const resolve = () => (locations ??= this.#outputLocations(data));
		// A directory's computed permalink can pass through the authored Liquid string.
		const dependencies = this.#symbols(data.permalink);
		if (fields.permalink !== undefined) dependencies.push("permalink");
		computed.add("page.url", async () => (await resolve()).url, dependencies);
		computed.add("page.outputPath", async () => (await resolve()).outputPath, dependencies);
		this.#addFields(computed, fields);
		const finish = await computed.setupData(data);
		if (finish) deferred.push(finish);
	}

	async getTemplates(data, deferred) {
		const rawInput = data.page.rawInput;
		const variants = "pagination" in data ? paginate(data, this.inputPath) : [data];
		const pages = [];
		for (const variant of variants) {
			await this.#compute(variant, deferred);
			const { page } = variant;
			pages.push({
				template: this,
				rawInput,
				pageNumber: variant.pagination?.pageNumber,
				data: variant,
				page,
				inputPath: this.inputPath,
				fileSlug: this.file.fileSlug,
				filePathStem: this.file.filePathStem,
				date: page.date,
				get outputPath() { return page.outputPath; },
				get url() { return page.url; },
				get templateContent() {
					if (Object.hasOwn(this, "_templateContent")) return this._templateContent;
					const path = this.inputPath + (this.pageNumber ? ` (page ${this.pageNumber})` : "");
					if (this.template.renderMode === "skip") {
						throw new TemplateContentUnrenderedTemplateError(
							`Tried to use templateContent on unrendered template: ${path}`,
						);
					}
					throw new TemplateContentPrematureUseError(`Tried to use templateContent too early on ${path}`);
				},
				set templateContent(content) {
					this._templateContent = content;
				},
				get content() { return this.templateContent; },
			});
		}
		return pages;
	}

	_write({ url, outputPath, rawInput }, finalContent) {
		if (!Buffer.isBuffer(finalContent) && typeof finalContent !== "string") {
			throw new Error(
				`The return value from the render function for the ${this.templateRender.extension} template was not a String or Buffer. Received ${finalContent}`,
			);
		}

		// Synchronous writes keep concurrent renders from exhausting file descriptors.
		mkdirSync(dirname(outputPath), { recursive: true });
		writeFileSync(outputPath, finalContent);
		if (this.logger.logsFiles) {
			const engine = this.templateRender.getReadableEnginesListDifferingFromFileExtension();
			const suffix = engine ? ` (${engine})` : "";
			this.logger.logWithOptions({
				message: `Writing ${outputPath} ${kleur.gray(`from ${this.inputPath}${suffix}`)}`,
			});
		}
		debug("%s written.", outputPath);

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
		const key = pageEntry.data.layout;
		if (this.templateRender.useLayouts && key) {
			content = await this.getLayout(key).renderLayoutPageEntry(pageEntry);
		}
		return runTransforms(content, pageEntry.data.page, this.config.transforms, this.logger);
	}

	async generateMapEntry(mapEntry, dryRun) {
		const results = [];
		if (this.renderMode !== "write") return results;

		for (const page of mapEntry._pages) {
			// Collection-only content was already rendered by TemplateMap.
			if (page.outputPath === false) continue;
			const content = await this.renderPageEntry(page);
			if (!dryRun && content !== undefined) results.push(this._write(page, content));
		}
		return results;
	}

	#fileDate(key) {
		const stat = statSync(this.inputPath);
		// Filesystems without birth time report the Unix epoch.
		return stat[key] ? new Date(stat[key]) : new Date();
	}

	async getMappedDate(value) {
		if (!value) {
			const date = this.inputPath.match(/\d{4}-\d{2}-\d{2}/)?.[0];
			return date ? fromISOtoDateUTC(date, this.inputPath) : this.#fileDate("birthtimeMs");
		}
		if (value instanceof Date && !Number.isNaN(value.getTime())) return value;
		if (typeof value !== "string") {
			throw new Error(`Expected a Date or ISO date string for \`date\` in ${this.inputPath}, got ${value}`);
		}
		const mode = value.toLowerCase();
		if (mode === "created") return this.#fileDate("birthtimeMs");
		if (mode === "last modified") return this.#fileDate("ctimeMs");
		if (mode === "git last modified" || mode === "git created") {
			const getTimestamp = mode === "git created" ? getCreatedTimestamp : getUpdatedTimestamp;
			const timestamp = await getTimestamp(this.inputPath);
			// Files not yet in git use the build time.
			return timestamp ? new Date(timestamp) : new Date();
		}
		return fromISOtoDateUTC(value, this.inputPath);
	}
}

export default Template;
