import { dataPath, getData, setPageData } from "#engine/data/data-path.js";
import { checkReservedPath } from "#engine/util/reserved-data.js";

const SUPPORTED_OPTIONS = [
  "data",
  "size",
  "alias",
  "before",
  "addAllPagesToCollections",
];

/**
 * @typedef {{ data: string, size: number, alias?: string, before?: (items: unknown[], data: Record<string, unknown>) => unknown[], addAllPagesToCollections?: boolean }} PaginationOptions
 */

/**
 * @param {unknown} options
 * @param {string} inputPath
 * @returns {asserts options is PaginationOptions}
 */
function validatePagination(options, inputPath) {
  if (
    !options ||
    typeof options !== "object" ||
    !("data" in options) ||
    typeof options.data !== "string" ||
    !("size" in options) ||
    typeof options.size !== "number" ||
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

/**
 * @param {Record<string, unknown>} data
 * @param {PaginationOptions} options
 * @param {string} inputPath
 */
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

/**
 * @param {unknown[]} items
 * @param {number} size
 */
function buildPages(items, size) {
  // A single-item page exposes the item itself as the alias, but
  // pagination.items is always an array.
  if (size === 1) return items;
  return Array.from({ length: Math.ceil(items.length / size) }, (_, index) =>
    items.slice(index * size, (index + 1) * size),
  );
}

/** @param {Record<string, unknown>} data */
export function paginationOf(data) {
  return data.pagination && typeof data.pagination === "object"
    ? /** @type {{ data?: unknown, pageNumber?: number, addAllPagesToCollections?: boolean }} */ (
        data.pagination
      )
    : undefined;
}

/** @param {unknown} page */
function copyPage(page) {
  return page && typeof page === "object" ? { ...page } : {};
}

/**
 * @param {Record<string, unknown>} data
 * @param {PaginationOptions} options
 * @param {unknown[]} pages
 * @param {unknown} page
 * @param {number} pageNumber
 * @returns {Record<string, unknown>}
 */
const buildVariant = (data, options, pages, page, pageNumber) => ({
  ...data,
  page: copyPage(data.page),
  pagination: {
    ...options,
    items: options.size === 1 ? [page] : page,
    pages,
    pageNumber,
  },
});

/**
 * Paginate an array, keeping shared data (especially collections) out of the
 * per-page copies. Each page resolves its own permalink with the alias in scope.
 * @param {Record<string, unknown>} data
 * @param {string} inputPath
 * @returns {Generator<Record<string, unknown>>}
 */
export function* paginate(data, inputPath) {
  validatePagination(data.pagination, inputPath);
  const aliasPath = data.pagination.alias
    ? dataPath(data, data.pagination.alias)
    : null;
  if (aliasPath) checkReservedPath(aliasPath, inputPath);

  const items = getPaginationItems(data, data.pagination, inputPath);
  const pages = buildPages(items, data.pagination.size);
  for (const [pageNumber, page] of pages.entries()) {
    const variant = buildVariant(
      data,
      data.pagination,
      pages,
      page,
      pageNumber,
    );
    if (aliasPath) setPageData(variant, aliasPath, page);
    yield variant;
  }
}
