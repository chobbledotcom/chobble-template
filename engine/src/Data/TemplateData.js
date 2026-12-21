import { existsSync, readFileSync } from "node:fs";
import { posix as path } from "node:path";
import { inspect } from "node:util";
import { isPlainObject, mergeData } from "./Merge.js";
import { getData, setData } from "./DataPath.js";
import { BuildError } from "../Errors.js";
import pkg from "../../package.json" with { type: "json" };
import { CONFIG_FILE } from "../TemplateConfig.js";
import { importProjectModule } from "../Util/ProjectModules.js";
import { fileKey } from "../Util/PathNormalizer.js";
import { checkReservedData } from "../Util/ReservedData.js";

export const LOCAL_DATA_SUFFIX = ".11tydata.js";
const [version] = pkg.version.split("-", 1);

class TemplateDataParseError extends BuildError {}

class TemplateData {
	// A new instance is created on every build, including watch rebuilds.
	#initialData;
	#globalData;
	#directoryFiles = new Map();
	#localData = new Map();

	constructor(config, files, env) {
		this.config = config;
		this.dirs = config.directories;
		this.inputDir = path.join(this.dirs.input, ".");
		this.files = files;
		this.env = env;
	}

	async #configurationData() {
		const data = {};
		for (const [key, value] of Object.entries(this.config.globalData)) {
			setData(data, key, typeof value === "function" ? await value() : value);
		}
		checkReservedData(data, CONFIG_FILE);

		data.eleventy = Object.freeze({
			version,
			generator: `Eleventy (Build Awesome) v${version}`,
			env: Object.freeze({ ...this.env }),
			directories: Object.freeze({ ...this.dirs }),
		});
		return data;
	}

	get #configuredData() {
		this.#initialData ??= this.#configurationData();
		return this.#initialData;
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
		const ordered = files.filter((file) => file.endsWith(".json"))
			.concat(files.filter((file) => file.endsWith(".js")));

		const data = {};
		const defaults = new Set();
		for (const file of ordered) {
			const ext = path.extname(file);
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
		return mergeData(data, configured);
	}

	getGlobalData() {
		this.#globalData ??= this.#loadGlobalData();
		return this.#globalData;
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

	async getTemplateDirectoryData(templatePath) {
		const { dir, name } = path.parse(path.normalize(templatePath));
		const inherited = this.#filesForDirectory(dir || ".");
		const sidecar = fileKey(path.join(dir, name + LOCAL_DATA_SUFFIX));
		// news/news.md shares its sidecar with the directory. Merge it only once.
		const files = name !== path.basename(dir) && existsSync(sidecar)
			? inherited.concat(sidecar)
			: inherited;

		const data = {};
		for (const file of files) {
			if (!this.#localData.has(file)) this.#localData.set(file, this.#loadLocalData(file));
			mergeData(data, await this.#localData.get(file));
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
