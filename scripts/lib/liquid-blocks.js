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

/** @param {Locations} locations @param {unknown} value @returns {Part} */
const blockLiteral = (locations, value) => {
  const node = locations.get(value)?.node;
  if (Array.isArray(value)) {
    return [
      atNode("[", node),
      value.map((item) => [blockLiteral(locations, item), ","]),
      "]",
    ];
  }
  if (!isPlainObject(value)) return atNode(JSON.stringify(value), node);
  const fields = Object.entries(value).map(([name, child]) => [
    atNode(member(name), fieldNode(locations, value, name, child)),
    ":",
    blockLiteral(locations, child),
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

/** Computed strings render before the block renderer selects a schema.
 * @param {unknown} node @param {unknown} original */
const renderedType = (node, original) =>
  node !== original &&
  isScalar(node) &&
  typeof node.value === "string" &&
  (node.value.includes("{{") || node.value.includes("{%"));

// A template-literal type can't enforce exactly two non-blank parts.
// Use the runtime predicate to admit only valid literals from this file.
/** @param {Locations} locations */
const pipeItemType = (locations) => {
  let type = "never";
  for (const node of locations.keys()) {
    if (isScalar(node) && isPipeItem(node.value))
      type += ` | ${JSON.stringify(node.value)}`;
  }
  return `type $PipeItem = ${type};\n`;
};

/** @param {unknown} blocks @param {Locations} locations @param {Record<string, string>} schemas @param {unknown} authored @returns {Part} */
export const checkBlocks = (blocks, locations, schemas, authored) => {
  // The renderer treats a falsy list (including a blank YAML value) as empty.
  const source = isScalar(blocks) ? blocks.value : blocks;
  if (!source) return "";
  if (!Array.isArray(blocks)) {
    return [
      "const ",
      atNode("$blocks", locations.get(blocks)?.node),
      ": unknown[] = ",
      blockLiteral(locations, blocks),
      ";\n",
    ];
  }
  const checks = blocks.map((block, i) => {
    const original = Array.isArray(authored) ? authored[i]?.type : undefined;
    if (renderedType(block?.type, original)) return "";
    return [
      "const ",
      atNode(`$block${i}`, locations.get(block)?.node),
      `: ${expectedBlock(block, schemas)} = `,
      blockLiteral(locations, block),
      ";\n",
    ];
  });
  return [pipeItemType(locations), checks];
};
