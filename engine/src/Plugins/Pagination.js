import lodash from "@11ty/lodash-custom";
import TemplateData from "../Data/TemplateData.js";
import { ProxyWrap } from "../Util/Objects/ProxyWrap.js";

// Paginate an array, keeping shared data (especially collections) out of the
// per-page copies. Each page resolves its own permalink with the alias in scope.
export function paginate(data, config, inputPath) {
	const options = data.pagination;
	if (!options || typeof options.data !== "string" || !Number.isInteger(options.size) || options.size < 1) {
		throw new Error(`Expected pagination.data and a positive integer pagination.size in ${inputPath}`);
	}
	for (const field of Object.keys(options)) {
		if (!["data", "size", "alias", "before", "addAllPagesToCollections"].includes(field)) {
			throw new Error(`Unsupported pagination option "${field}" in ${inputPath}`);
		}
	}
	const { data: key, size, alias, before } = options;
	for (const tag of TemplateData.getIncludedTagNames(data)) {
		if (key === `collections.${tag}`) {
			throw new Error(`Pagination in ${inputPath} both consumes and publishes ${key}`);
		}
	}

	const source = lodash.get(data, key);
	if (!Array.isArray(source)) {
		throw new Error(`Expected an array at ${key} for pagination in ${inputPath}`);
	}
	const items = before ? before.call(config.javascriptFunctions, source.slice(), data) : source;
	if (!Array.isArray(items)) {
		throw new Error(`Expected pagination.before to return an array in ${inputPath}`);
	}
	const groups = lodash.chunk(items, size);
	const pages = size === 1 ? items : groups;
	return groups.map((group, pageNumber) => {
		const overrides = { page: {}, pagination: { items: group, pages, pageNumber } };
		if (alias) lodash.set(overrides, alias, pages[pageNumber]);
		return ProxyWrap(overrides, data);
	});
}
