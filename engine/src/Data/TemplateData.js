import { existsSync, readFileSync } from "node:fs";
import { posix as path } from "node:path";
import lodash from "@11ty/lodash-custom";
import { Merge, isPlainObject } from "@11ty/eleventy-utils";

import { inspect } from "../Adapters/Packages/inspect.js";
import TemplateGlob from "../TemplateGlob.js";
import BaseError from "../Errors/BaseError.js";
import { getCorePackageJson } from "../Util/ImportJsonSync.js";
import { DynamicImport } from "../Util/Require.js";
import { DeepFreeze } from "../Util/Objects/DeepFreeze.js";
import { coerce } from "../Util/SemverCoerce.js";
import ReservedData from "../Util/ReservedData.js";

export const LOCAL_DATA_SUFFIX = ".11tydata.js";

class TemplateDataParseError extends BaseError {}

class TemplateData {
	// A new instance is created on every build, including watch rebuilds.
	#initialData;
	#globalData;
	#directoryFiles = new Map();
	#localData = new Map();
	globalDataModules = [];

	constructor(templateConfig, fileSystemSearch, env) {
		this.templateConfig = templateConfig;
		this.config = templateConfig.getConfig();
		this.dirs = templateConfig.directories;
		this.inputDir = path.join(this.dirs.input, ".");
		this.fileSystemSearch = fileSystemSearch;
		this.env = env;
	}

	async #configurationData() {
		const data = {};
		for (const [key, value] of Object.entries(this.config.globalData)) {
			lodash.set(data, key, typeof value === "function" ? await value() : value);
		}
		ReservedData.check(data, this.templateConfig.getActiveConfigPath());

		const version = coerce(getCorePackageJson().version).toString();
		data.eleventy = DeepFreeze({
			version,
			generator: `Eleventy (Build Awesome) v${version}`,
			env: { ...this.env },
			directories: { ...this.dirs.getUserspaceInstance() },
		});
		return data;
	}

	get #configuredData() {
		this.#initialData ??= this.#configurationData();
		return this.#initialData;
	}

	async #loadModule(file) {
		const value = await DynamicImport(file, this.templateConfig.isEsm ? "esm" : "cjs");
		return typeof value === "function" ? value(await this.#configuredData) : value;
	}

	#loadJson(file) {
		try {
			return JSON.parse(readFileSync(file, "utf8").trim());
		} catch (error) {
			throw new TemplateDataParseError(`Having trouble parsing data file ${file}`, error);
		}
	}

	async #loadGlobalData() {
		const configured = await this.#configuredData;
		const files = await this.fileSystemSearch.search(
			"global-data",
			TemplateGlob.normalizePath(this.dirs.data, "**/*.{json,js}"),
		);
		// Matching modules (e.g. config.js) override their JSON defaults.
		this.globalDataModules = files.filter((file) => file.endsWith(".js"));
		const ordered = files.filter((file) => file.endsWith(".json")).concat(this.globalDataModules);
		await this.config.events.emit("buildawesome.globaldatafiles", ordered);

		const data = {};
		const defaults = new Set();
		for (const file of ordered) {
			const ext = path.extname(file);
			const stem = path.relative(this.dirs.data, file).slice(0, -ext.length);
			const keys = stem.split("/");
			if (ext === ".json") {
				lodash.set(data, keys, this.#loadJson(file));
				defaults.add(stem);
			} else {
				const value = await this.#loadModule(file);
				lodash.set(data, keys, defaults.has(stem) ? Merge(lodash.get(data, keys), value) : value);
			}
			ReservedData.check(data, file);
		}
		return Merge(data, configured);
	}

	getGlobalData() {
		this.#globalData ??= this.#loadGlobalData();
		return this.#globalData;
	}

	#filesForDirectory(dir) {
		if (this.#directoryFiles.has(dir)) return this.#directoryFiles.get(dir);

		const parent = path.dirname(dir);
		const inherited = dir === this.inputDir || dir === parent ? [] : this.#filesForDirectory(parent);
		const file = TemplateGlob.normalizePath(dir, path.basename(dir) + LOCAL_DATA_SUFFIX);
		const files = dir !== "." && existsSync(file) ? inherited.concat(file) : inherited;
		this.#directoryFiles.set(dir, files);
		return files;
	}

	async #loadLocalData(file) {
		const data = await this.#loadModule(file);
		if (!isPlainObject(data)) {
			throw new TemplateDataParseError(`Expected an object from data file ${file}`);
		}
		return TemplateData.cleanupData({ ...data }, { file });
	}

	async getTemplateDirectoryData(templatePath) {
		const { dir, name } = path.parse(path.normalize(templatePath));
		const inherited = this.#filesForDirectory(dir || ".");
		const sidecar = TemplateGlob.normalizePath(dir, name + LOCAL_DATA_SUFFIX);
		// news/news.md shares its sidecar with the directory. Merge it only once.
		const files = name !== path.basename(dir) && existsSync(sidecar)
			? inherited.concat(sidecar)
			: inherited;
		await this.config.events.emit("buildawesome.datafiles", files);

		const data = {};
		for (const file of files) {
			if (!this.#localData.has(file)) this.#localData.set(file, this.#loadLocalData(file));
			Merge(data, await this.#localData.get(file));
		}
		return data;
	}

	/* Like cleanupData() but does not mutate */
	static getCleanedTagsImmutable(data, options = {}) {
		let tags = [];

		if (isPlainObject(data) && data.tags) {
			if (typeof data.tags === "string") {
				tags = (data.tags || "").split(",");
			} else if (Array.isArray(data.tags)) {
				tags = data.tags;
			} else if (data.tags) {
				throw new Error(
					`String or Array expected for \`tags\`${options.file ? ` in template: ${options.file}` : ""}. Received: ${inspect(data.tags)}`,
				);
			}

			// Deduplicate tags
			// Coerce to string #3875
			return [...new Set(tags)].map((entry) => String(entry));
		}

		return tags;
	}

	static cleanupData(data, options = {}) {
		if (isPlainObject(data) && "tags" in data) {
			data.tags = this.getCleanedTagsImmutable(data, options);
		}

		return data;
	}

	static getNormalizedExcludedCollections(data) {
		let excludes = [];
		const excludeValue = data.eleventyExcludeFromCollections;
		if (excludeValue !== true) {
			if (Array.isArray(excludeValue)) {
				excludes = excludeValue;
			} else if (typeof excludeValue === "string") {
				excludes = (excludeValue || "").split(",");
			}
		}

		return {
			excludes,
			excludeAll: excludeValue === true,
		};
	}

	static getIncludedCollectionNames(data) {
		let tags = TemplateData.getCleanedTagsImmutable(data);

		let { excludes, excludeAll } = TemplateData.getNormalizedExcludedCollections(data);
		if (excludeAll) {
			return [];
		}

		return ["all", ...tags].filter((tag) => !excludes.includes(tag));
	}

	static getIncludedTagNames(data) {
		return this.getIncludedCollectionNames(data).filter((tagName) => tagName !== "all");
	}
}

export default TemplateData;
