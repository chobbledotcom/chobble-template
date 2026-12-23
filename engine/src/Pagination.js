import { dataPath, getData, setPageData } from "./Data/DataPath.js";
import { checkReservedPath } from "./Util/ReservedData.js";

const SUPPORTED_OPTIONS = [
  "data",
  "size",
  "alias",
  "before",
  "addAllPagesToCollections",
];

function validatePagination(options, inputPath) {
  if (
    !options ||
    typeof options.data !== "string" ||
    !Number.isInteger(options.size) ||
    options.size < 1
  ) {
    throw new Error(
      `Expected pagination.data and a positive integer pagination.size in ${inputPath}`,
    );
  }
  for (const field of Object.keys(options)) {
    if (!SUPPORTED_OPTIONS.includes(field)) {
      throw new Error(
        `Unsupported pagination option "${field}" in ${inputPath}`,
      );
    }
  }
}

function getPaginationItems(data, { data: key, before }, inputPath) {
  const source = getData(data, key);
  if (!Array.isArray(source)) {
    throw new Error(
      `Expected an array at ${key} for pagination in ${inputPath}`,
    );
  }
  const items = before ? before(source.slice(), data) : source;
  if (!Array.isArray(items)) {
    throw new Error(
      `Expected pagination.before to return an array in ${inputPath}`,
    );
  }
  return items;
}

function buildPages(items, size) {
  // A single-item page exposes the item itself as the alias, but
  // pagination.items is always an array.
  if (size === 1) return items;
  return Array.from({ length: Math.ceil(items.length / size) }, (_, index) =>
    items.slice(index * size, (index + 1) * size),
  );
}

// Paginate an array, keeping shared data (especially collections) out of the
// per-page copies. Each page resolves its own permalink with the alias in scope.
export function* paginate(data, inputPath) {
  const options = data.pagination;
  validatePagination(options, inputPath);
  const { size, alias } = options;
  const aliasPath = alias ? dataPath(data, alias) : null;
  if (aliasPath) checkReservedPath(aliasPath, inputPath);

  const items = getPaginationItems(data, options, inputPath);
  const pages = buildPages(items, size);
  for (const [pageNumber, page] of pages.entries()) {
    const variant = {
      ...data,
      page: { ...data.page },
      pagination: {
        ...options,
        items: size === 1 ? [page] : page,
        pages,
        pageNumber,
      },
    };
    if (aliasPath) setPageData(variant, aliasPath, page);
    yield variant;
  }
}
