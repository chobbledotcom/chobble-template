import { isMap, isNode, isPair, isScalar, Scalar, visit } from "yaml";
import { isPlainObject } from "#engine/Data/Merge.js";
import { member } from "#scripts/lib/liquid-expressions.js";
import { isPipeItem } from "#utils/block-schema/shared.js";

/**
 * @typedef {import("yaml").Node} Node
 * @typedef {import("#scripts/lib/liquid-parts.js").Part} Part
 * @typedef {Map<unknown, { node: Node, key?: Node }>} Locations
 */

/** @param {unknown} parent */
const pairKey = (parent) =>
  isPair(parent) && isNode(parent.key) ? parent.key : undefined;

/** YAML resolves aliases and merges before the data cascade runs. Keep the
 * parsed node and its key on the converted value's identity, not its path:
 * an inherited field still belongs to the line where it was written.
 * @param {import("yaml").Document} doc @param {Locations} locations */
export const locateValues = (doc, locations) => {
  visit(doc, {
    Scalar: (role, node, path) => {
      if (role === "key" || isScalar(node.value)) return;
      locations.set(node, { node, key: pairKey(path.at(-1)) });
      const wrapper = new Scalar(node);
      wrapper.anchor = node.anchor;
      return wrapper;
    },
    Collection: (_, node, path) => {
      // Delegate to YAML so << merges and alias limits still apply.
      const convert = node.toJSON.bind(node);
      const key = pairKey(path.at(-1));
      /** @param {Parameters<import("yaml").YAMLMap["toJSON"]>} args */
      const withLocation = (...args) => {
        const value = convert(...args);
        locations.set(value, { node, key });
        return value;
      };
      node.toJSON = withLocation;
    },
  });
};

/** @param {string} text @param {Node | undefined} node @returns {Part} */
const atNode = (text, node) => {
  if (!node?.range) return text;
  const [start, end] = node.range;
  return { text, start, length: end - start, kind: 1 };
};

/** @param {Locations} locations @param {object} owner @param {string} name @param {unknown} value */
const fieldNode = (locations, owner, name, value) => {
  const map = locations.get(owner)?.node;
  if (isMap(map)) {
    const pair = map.items.find(
      ({ key }) => isScalar(key) && key.value === name,
    );
    if (isNode(pair?.key)) return pair.key;
  }
  return locations.get(value)?.key;
};

/** Computed writes are masked out of the authored tree, even if a YAML
 * alias writes the same node back to its original position.
 * @param {unknown} node @param {unknown} authored */
const renderedString = (node, authored) =>
  authored === undefined &&
  isScalar(node) &&
  typeof node.value === "string" &&
  (node.value.includes("{{") || node.value.includes("{%"));

// Mark individual items, not their text: an identical literal elsewhere
// must still pass the runtime predicate. Rendered items are still strings.
const pipeItem =
  "declare const $pipeItem: string & { readonly pipe: unique symbol };\n";

/** @param {Locations} locations @param {unknown} item @param {unknown} authored @returns {Part} */
const itemLiteral = (locations, item, authored) =>
  renderedString(item, authored) || (isScalar(item) && isPipeItem(item.value))
    ? atNode("$pipeItem", locations.get(item)?.node)
    : blockLiteral(locations, item, authored);

/** @param {Locations} locations @param {unknown} value @param {unknown} authored @returns {Part} */
const blockLiteral = (locations, value, authored) => {
  const node = locations.get(value)?.node;
  if (Array.isArray(value)) {
    const items = Array.isArray(authored) ? authored : undefined;
    return [
      atNode("[", node),
      value.map((item, i) => [itemLiteral(locations, item, items?.[i]), ","]),
      "]",
    ];
  }
  if (!isPlainObject(value)) return atNode(JSON.stringify(value), node);
  const original = isPlainObject(authored) ? authored : undefined;
  const fields = Object.entries(value).map(([name, child]) => [
    atNode(member(name), fieldNode(locations, value, name, child)),
    ":",
    blockLiteral(locations, child, original?.[name]),
    ",",
  ]);
  return [atNode("{", node), fields, "}"];
};

/** A known discriminator needs only its own schema. Keep unknown block names
 * checked against the registry without copying the entire union per page.
 * @param {unknown} block @param {Record<string, string>} schemas */
const expectedBlock = (block, schemas) => {
  const type = isPlainObject(block) && isScalar(block.type) && block.type.value;
  if (typeof type === "string" && Object.hasOwn(schemas, type))
    return schemas[type];
  return `{ type: ${Object.keys(schemas)
    .map((name) => JSON.stringify(name))
    .join(" | ")}; [field: string]: unknown }`;
};

/** @param {unknown} blocks @param {Locations} locations @param {Record<string, string>} schemas @param {unknown} authored @returns {Part} */
export const checkBlocks = (blocks, locations, schemas, authored) => {
  // The renderer treats a falsy list (including a blank YAML value) as empty.
  const source = isScalar(blocks) ? blocks.value : blocks;
  if (!source) return "";
  if (!Array.isArray(blocks)) {
    return [
      pipeItem,
      "const ",
      atNode("$blocks", locations.get(blocks)?.node),
      ": unknown[] = ",
      blockLiteral(locations, blocks, authored),
      ";\n",
    ];
  }
  const checks = blocks.map((block, i) => {
    const original = Array.isArray(authored) ? authored[i] : undefined;
    if (renderedString(block?.type, original?.type)) return "";
    return [
      "const ",
      atNode(`$block${i}`, locations.get(block)?.node),
      `: ${expectedBlock(block, schemas)} = `,
      blockLiteral(locations, block, original),
      ";\n",
    ];
  });
  return [pipeItem, checks];
};
