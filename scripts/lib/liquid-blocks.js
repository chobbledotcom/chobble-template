import { posix } from "node:path";
import { isMap, isNode, isPair, isScalar, Scalar, visit } from "yaml";
import { isPlainObject } from "#engine/Data/Merge.js";
import { member } from "#scripts/lib/liquid-expressions.js";
import { isPipeItem } from "#utils/block-schema/shared.js";
import { normaliseSlug } from "#utils/slug-utils.js";

/**
 * @typedef {import("yaml").Node} Node
 * @typedef {import("#scripts/lib/liquid-parts.js").Part} Part
 * @typedef {import("#scripts/lib/liquid-parts.js").Target} Target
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

/** @param {string} text @param {Node | undefined} node @param {Target} [target] @returns {Part} */
const atNode = (text, node, target) => {
  if (!node?.range) return text;
  const [start, end] = node.range;
  return { text, start, length: end - start, kind: 1, target };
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

const imageFields = new Set([
  "image",
  "figure_src",
  "thumbnail_url",
  "figure_thumbnail_url",
]);

/** @param {string} slug @param {string} field @returns {Target | undefined} */
const blockTarget = (slug, field) => {
  if (imageFields.has(field)) return "Image";
  if (field === "collection") return "Collection";
  switch (`${slug}.${field}`) {
    case "snippet.reference":
      return "Snippet";
    case "include.file":
      return "Include";
    case "downloads.file":
      return "Download";
    case "items-array.items":
      return "Item";
  }
};

/** @param {unknown} value @returns {value is Scalar<string>} */
const staticText = (value) =>
  isScalar(value) &&
  typeof value.value === "string" &&
  value.value.length > 0 &&
  !value.value.includes("{{") &&
  !value.value.includes("{%");

/** Computed writes are masked in the authored tree, including aliases.
 * @param {unknown} node @param {unknown} authored */
const renderedString = (node, authored) =>
  authored === undefined &&
  isScalar(node) &&
  typeof node.value === "string" &&
  (node.value.includes("{{") || node.value.includes("{%"));

const pipeItem =
  "declare const $pipeItem: string & { readonly pipe: unique symbol };\n";

/** @param {Locations} locations @param {unknown[]} values @param {string} slug
 * @param {unknown} authored @param {Target} [target] @returns {Part} */
const blockArray = (locations, values, slug, authored, target) => {
  const items = Array.isArray(authored) ? authored : undefined;
  const entries = values.map((item, i) => {
    const original = items?.[i];
    const shorthand =
      !target &&
      (renderedString(item, original) ||
        (isScalar(item) && isPipeItem(item.value)));
    return [
      shorthand
        ? atNode("$pipeItem", locations.get(item)?.node)
        : blockLiteral(locations, item, slug, original, target),
      ",",
    ];
  });
  return [atNode("[", locations.get(values)?.node), entries, "]"];
};

/** @param {Locations} locations @param {unknown} value @param {string} slug
 * @param {unknown} authored @param {Target} [target] @returns {Part} */
const blockLiteral = (locations, value, slug, authored, target) => {
  if (Array.isArray(value))
    return blockArray(locations, value, slug, authored, target);
  const node = locations.get(value)?.node;
  if (!isPlainObject(value))
    return atNode(
      JSON.stringify(value),
      node,
      staticText(value) ? target : undefined,
    );
  const original = isPlainObject(authored) ? authored : undefined;
  const fields = Object.entries(value).map(([name, child]) => [
    atNode(member(name), fieldNode(locations, value, name, child)),
    ":",
    blockLiteral(
      locations,
      child,
      slug,
      original?.[name],
      blockTarget(slug, name),
    ),
    ",",
  ]);
  return [atNode("{", node), fields, "}"];
};

/** A known discriminator needs only its own schema. Keep unknown block names
 * checked against the registry without copying the entire union per page.
 * @param {string} type @param {Record<string, string>} schemas */
const expectedBlock = (type, schemas) => {
  if (Object.hasOwn(schemas, type)) return schemas[type];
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
      blockLiteral(locations, blocks, "", authored),
      ";\n",
    ];
  }
  const checks = blocks.map((block, i) => {
    const original = Array.isArray(authored) ? authored[i] : undefined;
    if (renderedString(block?.type, original?.type)) return "";
    const type = isScalar(block?.type) ? String(block.type.value) : "";
    return [
      "const ",
      atNode(`$block${i}`, locations.get(block)?.node),
      `: ${expectedBlock(type, schemas)} = `,
      blockLiteral(locations, block, type, original),
      ";\n",
    ];
  });
  return [pipeItem, checks];
};

/** @param {unknown} node @param {Target} target @returns {Part} */
const pageReference = (node, target) => {
  if (Array.isArray(node))
    return node.map((child) => pageReference(child, target));
  if (!staticText(node)) return "";
  const value = target === "Layout" ? posix.normalize(node.value) : node.value;
  const name = target === "Category" ? normaliseSlug(value) : value;
  return [atNode(JSON.stringify(name), node, target), ";\n"];
};

/** @param {Record<string, unknown>} data @param {string} file @param {Locations} locations */
export const checkPageReferences = (data, file, locations) => [
  data.tags && !Array.isArray(data.tags) && !/\.ya?ml$/.test(file)
    ? [
        "const ",
        atNode("$tags", locations.get(data.tags)?.node),
        `: string | false | 0 | null = ${JSON.stringify(data.tags)};\n`,
      ]
    : "",
  pageReference(data.layout, "Layout"),
  pageReference(data.thumbnail, "Thumbnail"),
  pageReference(data.gallery, "Image"),
  file.startsWith("reviews/") ? pageReference(data.avatar, "Image") : "",
  file.startsWith("guide-pages/")
    ? pageReference(data["guide-category"], "Category")
    : "",
];
