import { existsSync, readFileSync } from "node:fs";
import { posix as path } from "node:path";
import { inspect } from "node:util";
import { isPlainObject, mergeData } from "./Merge.js";
import { getData, setData } from "./DataPath.js";
import { BuildError } from "../Errors.js";
import { CONFIG_FILE } from "../TemplateConfig.js";
import { importProjectModule } from "../Util/ProjectModules.js";
import { fileKey } from "../Util/PathNormalizer.js";
import { checkReservedData } from "../Util/ReservedData.js";

export const LOCAL_DATA_SUFFIX = ".11tydata.js";

class TemplateDataParseError extends BuildError {}

class TemplateData {
	// A new instance is created on every build, including watch rebuilds.
	#initialData;
	#globalData;
	#directoryFiles = new Map();
	#localData = new Map();

	constructor(config, files) {
		this.config = config;
		this.dirs = config.directories;
		this.inputDir = path.join(this.dirs.input, ".");
		this.files = files;
	}

	async #configurationData() {
		const data = {};
		for (const [key, value] of Object.entries(this.config.globalData)) {
			setData(data, key, typeof value === "function" ? await value() : value);
		}
		checkReservedData(data, CONFIG_FILE);
		return data;
	}

	get #configuredData() {
		return this.#initialData ??= this.#configurationData();
	}

	async #loadModule(file) {
		const value = await importProjectModule(file);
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
		const files = await this.files.getGlobalDataFiles();
		// Matching modules (e.g. config.js) override their JSON defaults.
		const data = {};
		const defaults = new Set();
		for (const ext of [".json", ".js"]) {
			for (const file of files) {
				if (!file.endsWith(ext)) continue;
				const stem = path.relative(this.dirs.data, file).slice(0, -ext.length);
				const keys = stem.split("/");
				if (ext === ".json") {
					setData(data, keys, this.#loadJson(file));
					defaults.add(stem);
				} else {
					const value = await this.#loadModule(file);
					setData(data, keys, defaults.has(stem) ? mergeData(getData(data, keys), value) : value);
				}
				checkReservedData(data, file);
			}
		}
		return mergeData(data, configured);
	}

	getGlobalData() {
		return this.#globalData ??= this.#loadGlobalData();
	}

	#filesForDirectory(dir) {
		if (this.#directoryFiles.has(dir)) return this.#directoryFiles.get(dir);

		const parent = path.dirname(dir);
		const inherited = dir === this.inputDir || dir === parent ? [] : this.#filesForDirectory(parent);
		const file = fileKey(path.join(dir, path.basename(dir) + LOCAL_DATA_SUFFIX));
		const files = dir !== "." && existsSync(file) ? inherited.concat(file) : inherited;
		this.#directoryFiles.set(dir, files);
		return files;
	}

	async #loadLocalData(file) {
		const data = await this.#loadModule(file);
		if (!isPlainObject(data)) {
			throw new TemplateDataParseError(`Expected an object from data file ${file}`);
		}
		return TemplateData.cleanupData({ ...data }, file);
	}

	#localFile(file) {
		if (!this.#localData.has(file)) this.#localData.set(file, this.#loadLocalData(file));
		return this.#localData.get(file);
	}

	async getTemplateDirectoryData(templatePath) {
		const { dir, name } = path.parse(path.normalize(templatePath));
		const data = {};
		for (const file of this.#filesForDirectory(dir || ".")) {
			mergeData(data, await this.#localFile(file));
		}
		// news/news.md shares its sidecar with the directory. Merge it only once.
		if (name !== path.basename(dir)) {
			const sidecar = fileKey(path.join(dir, name + LOCAL_DATA_SUFFIX));
			if (existsSync(sidecar)) mergeData(data, await this.#localFile(sidecar));
		}
		return data;
	}

	static #tags(tags, file) {
		if (!tags) return [];
		if (typeof tags === "string") return tags.split(",");
		if (Array.isArray(tags)) return tags;
		const source = file ? ` in template: ${file}` : "";
		throw new Error(`String or Array expected for \`tags\`${source}. Received: ${inspect(tags, { depth: null })}`);
	}

	static cleanupData(data, file) {
		checkReservedData(data, file);
		if ("tags" in data) data.tags = [...new Set(this.#tags(data.tags, file).map(String))];
		return data;
	}

	static getIncludedCollectionNames(data) {
		const exclude = data.eleventyExcludeFromCollections;
		if (exclude === true) return [];
		// Merging layout, directory and page data can repeat a tag. Index each
		// page just once, even if the author also supplied the implicit "all".
		const names = new Set(["all"]);
		for (const tag of this.#tags(data.tags)) {
			const name = String(tag);
			if (name) names.add(name);
		}
		if (typeof exclude === "string") names.delete(exclude);
		else if (Array.isArray(exclude)) {
			for (const name of exclude) names.delete(name);
		}
		return names;
	}
}

export default TemplateData;
