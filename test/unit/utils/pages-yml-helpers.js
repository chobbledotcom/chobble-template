/**
 * Shared helpers for tests that parse .pages.yml.
 */

/**
 * @param {unknown} node
 * @param {(obj: Record<string, unknown>) => void} visit
 */
const walkYamlObjects = (node, visit) => {
  if (Array.isArray(node)) {
    for (const entry of node) walkYamlObjects(entry, visit);
    return;
  }
  if (!node || typeof node !== "object") return;
  visit(/** @type {Record<string, unknown>} */ (node));
  for (const value of Object.values(node)) walkYamlObjects(value, visit);
};

/**
 * Walk a parsed Pages CMS YAML tree and collect every block reference
 * (`{name, component}` entries) from any `blocks:` list of a `type: block`
 * field — those are the block types actually reachable from the CMS UI.
 *
 * @param {unknown} node
 * @param {Array<{name: string, component: string}>} [acc]
 * @returns {Array<{name: string, component: string}>}
 */
export const collectBlockReferences = (node, acc = []) => {
  walkYamlObjects(node, (obj) => {
    if (obj.type === "block" && Array.isArray(obj.blocks)) {
      acc.push(...obj.blocks);
    }
  });
  return acc;
};

/**
 * @param {unknown} node
 * @param {object[]} [acc]
 * @returns {object[]}
 */
export const collectReferenceFields = (node, acc = []) => {
  walkYamlObjects(node, (obj) => {
    if (obj.type === "reference") acc.push(obj);
  });
  return acc;
};

/**
 * @param {{content: object[]}} pagesConfig
 * @returns {Map<string, object>}
 */
export const getCollectionMap = (pagesConfig) =>
  new Map(
    pagesConfig.content
      .filter((entry) => entry.type === "collection")
      .map((entry) => [entry.name, entry]),
  );
