import { getData, setData } from "../Data/DataPath.js";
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

	const source = getData(data, key);
	if (!Array.isArray(source)) {
		throw new Error(`Expected an array at ${key} for pagination in ${inputPath}`);
	}
	const items = before ? before.call(config.javascriptFunctions, source.slice(), data) : source;
	if (!Array.isArray(items)) {
		throw new Error(`Expected pagination.before to return an array in ${inputPath}`);
	}
	// A single-item page exposes the item itself as the alias, but
	// pagination.items is always an array.
	const pages = size === 1 ? items : Array.from(
		{ length: Math.ceil(items.length / size) },
		(_, index) => items.slice(index * size, (index + 1) * size),
	);
	return pages.map((page, pageNumber) => {
		const group = size === 1 ? [page] : page;
		const overrides = { page: {}, pagination: { items: group, pages, pageNumber } };
		if (alias) setData(overrides, alias, page);
		return ProxyWrap(overrides, data);
	});
}
