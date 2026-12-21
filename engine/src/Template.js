import { mkdirSync, statSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { styleText } from "node:util";
import { isPlainObject, mergeData } from "./Data/Merge.js";
import { createDebug } from "./Util/DebugLogUtil.js";
import TemplateContent from "./TemplateContent.js";
import { defaultPermalink, outputLocations } from "./TemplatePermalink.js";
import TemplateLayout from "./TemplateLayout.js";
import { templateFileInfo } from "./TemplateFileSlug.js";
import ComputedData from "./Data/ComputedData.js";
import { paginate } from "./Pagination.js";
import { BuildError, TemplateContentPrematureUseError } from "./Errors.js";
import { fromISOtoDateUTC } from "./Util/DateParse.js";
import { checkReservedData } from "./Util/ReservedData.js";
import { runTransforms } from "./Util/TransformsUtil.js";

const debug = createDebug("Template");

class TemplateContentUnrenderedTemplateError extends BuildError {}

// An explicit false, null or empty string suppresses both the wrapper and
// its data. Only front matter hasn't already passed through mergeData.
function layoutKey(frontMatter, local, global) {
	if (Object.hasOwn(frontMatter, "override:layout")) return frontMatter["override:layout"];
	if (Object.hasOwn(frontMatter, "layout")) return frontMatter.layout;
	return Object.hasOwn(local, "layout") ? local.layout : global.layout;
}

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
		const layout = this.templateRender.useLayouts && layoutKey(frontMatterData, localData, globalData);
		const layoutData = layout && this.getLayout(layout).getData();
		const mergedData = mergeData({}, globalData, layoutData, localData, frontMatterData);
		checkReservedData(mergedData, this.inputPath, globalData.eleventy);
		return mergeData(mergedData, { page: {
			inputPath: this.inputPath,
			fileSlug: this.file.fileSlug,
			filePathStem: this.file.filePathStem,
			outputFileExtension: this.templateRender.outputFileExtension,
			templateSyntax: this.templateRender.syntax,
			date: this.getMappedDate(mergedData.date),
			rawInput: content,
		} });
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

	#addFields(computed, fields, prefix = "") {
		for (const [name, value] of Object.entries(fields)) {
			const key = prefix + name;
			if (isPlainObject(value)) {
				this.#addFields(computed, value, `${key}.`);
			} else if (typeof value === "string" || Array.isArray(value)) {
				computed.add(key, (data) => this.#renderValue(value, data));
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

		checkReservedData(fields, this.inputPath);
		const computed = new ComputedData();
		// A function-valued permalink must run only once for both fields.
		let locations;
		// Cache only a completed lookup: a read of a pending field interrupts it.
		const resolve = async (input) => (locations ??= await this.#outputLocations(input));
		computed.add("page.url", async (input) => (await resolve(input)).url);
		computed.add("page.outputPath", async (input) => (await resolve(input)).outputPath);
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
					throw new TemplateContentPrematureUseError(`Tried to use templateContent too early on ${path}`, this);
				},
				set templateContent(content) {
					this._templateContent = content;
				},
				get content() { return this.templateContent; },
			});
		}
		return pages;
	}

	#write(outputPath, finalContent) {
		if (!Buffer.isBuffer(finalContent) && typeof finalContent !== "string") {
			throw new Error(
				`The return value from the render function for the ${this.templateRender.extension} template was not a String or Buffer. Received ${finalContent}`,
			);
		}

		// Synchronous writes keep concurrent renders from exhausting file descriptors.
		mkdirSync(dirname(outputPath), { recursive: true });
		writeFileSync(outputPath, finalContent);
		if (this.logger.logsFiles) {
			const { extension } = this.templateRender;
			const suffix = extension === "md" || extension === "html" ? " (liquid)" : "";
			this.logger.logWithOptions({
				message: `Writing ${outputPath} ${styleText("gray", `from ${this.inputPath}${suffix}`)}`,
			});
		}
		debug("%s written.", outputPath);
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
		if (this.renderMode !== "write") return 0;
		let written = 0;

		for (const page of mapEntry._pages) {
			// Collection-only content was already rendered by TemplateMap.
			if (page.outputPath === false) continue;
			const content = await this.renderPageEntry(page);
			if (dryRun || content === undefined) continue;
			this.#write(page.outputPath, content);
			written++;
		}
		return written;
	}

	#fileDate(key) {
		const stat = statSync(this.inputPath);
		// Filesystems without birth time report the Unix epoch.
		return stat[key] ? new Date(stat[key]) : new Date();
	}

	getMappedDate(value) {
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
		return fromISOtoDateUTC(value, this.inputPath);
	}
}

export default Template;
