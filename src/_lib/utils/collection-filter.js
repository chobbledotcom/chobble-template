/**
 * @typedef {object} FilterConfig
 * @property {string} property - Dot-notation path (e.g. "url", "data.title")
 * @property {string} [includes] - Value the property must contain
 * @property {string} [equals] - Value the property must exactly match
 */

/**
 * Match a single non-array value against a filter config.
 * @param {unknown} value
 * @param {Partial<FilterConfig>} filterConfig
 */
const matchesValue = (value, filterConfig) => {
  const stringValue = String(value);
  if (filterConfig.includes !== undefined)
    return stringValue.includes(filterConfig.includes);
  return stringValue === filterConfig.equals;
};

/**
 * Filters a collection of Eleventy items based on a filter config object.
 *
 * When the resolved property value is an array, the filter matches if any
 * element matches the operator (per-element exact match for `equals`,
 * per-element substring for `includes`).
 *
 * @template {object} T
 * @param {readonly T[]} items - Eleventy collection items
 * @param {Partial<FilterConfig> | null | undefined} filterConfig - Filter configuration
 * @returns {T[]} Filtered items
 */
const filterItems = (items, filterConfig) => {
  if (!filterConfig) return [...items];
  if (!filterConfig.property) {
    throw new Error(
      `Block filter requires a "property" field, got: ${JSON.stringify(filterConfig)}`,
    );
  }
  if (
    filterConfig.includes === undefined &&
    filterConfig.equals === undefined
  ) {
    throw new Error(
      `Block filter requires an operator ("includes" or "equals"), got: ${JSON.stringify(filterConfig)}`,
    );
  }
  const parts = filterConfig.property.split(".");
  /** @param {unknown} item @returns {unknown} */
  const getNestedProperty = (item) =>
    parts.reduce(
      (current, part) =>
        current && typeof current === "object" && part in current
          ? Object.getOwnPropertyDescriptor(current, part)?.value
          : undefined,
      item,
    );
  return items.filter((item) => {
    const value = getNestedProperty(item);
    if (value === undefined || value === null) return false;
    return Array.isArray(value)
      ? value.some((v) => matchesValue(v, filterConfig))
      : matchesValue(value, filterConfig);
  });
};

export { filterItems };
