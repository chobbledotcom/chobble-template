/** Load the live block registry in a fresh process for each mapper project. */
import { globSync } from "tinyglobby";
import { join, SRC_DIR } from "#lib/paths.js";
import { runIfMain } from "#scripts/lib/is-main-module.js";
import {
  CONTAINER_FIELDS,
  HERO_CONTENT_FIELDS,
  ITEMS_FILTERABLE_FIELDS,
} from "#utils/block-schema/shared.js";
import { SPLIT_BASE_FIELDS } from "#utils/block-schema/split-shared.js";
import { BLOCK_SCHEMAS, getBlockTemplate } from "#utils/block-schema.js";

/** @typedef {import("#scripts/customise-cms/blocks.js").BlockFieldSchema & { allowPipeDelimitedItems?: boolean }} Field */

// The field factories erase the types of nested field definitions to object.
const schemas = /** @type {Record<string, Record<string, Field>>} */ (
  BLOCK_SCHEMAS
);
const sharedFields = /** @type {Record<string, Record<string, Field>>} */ ({
  hero: HERO_CONTENT_FIELDS,
  split: SPLIT_BASE_FIELDS,
  items: ITEMS_FILTERABLE_FIELDS,
});

/** @param {Field} field @returns {string} */
const valueType = ({ type, fields }) => {
  if (fields) return `{ ${properties(fields)} }`;
  if (type === "number" || type === "boolean") return type;
  if (["string", "markdown", "image", "reference"].includes(type)) {
    return "string";
  }
  throw new Error(`No Liquid type for block field of type "${type}"`);
};

/** @param {Field} field */
const fieldType = (field) => {
  const value = valueType(field);
  const item = field.allowPipeDelimitedItems
    ? `PipeDelimited<${value}>`
    : value;
  return field.list ? `Array<${item}>` : item;
};

/** @param {Record<string, Field>} fields @returns {string} */
const properties = (fields) =>
  Object.entries(fields)
    .map(([name, field]) => {
      // Defaults are applied before rendering, including false and empty strings.
      const optional = field.required || "default" in field ? "" : "?";
      return `${JSON.stringify(name)}${optional}: ${fieldType(field)};`;
    })
    .join(" ");

/** @param {string} type */
const blockType = (type) => {
  const fields = { ...CONTAINER_FIELDS, ...schemas[type] };
  return `{ type: ${JSON.stringify(type)}; ${properties(fields)} }`;
};

const scopes = () => {
  const templates = Map.groupBy(Object.keys(schemas), getBlockTemplate);
  const paths = globSync(["**/*.html", "**/*.liquid"], {
    cwd: join(SRC_DIR, "_includes"),
  }).sort();
  const shared = `{
    formField: ${valueType(schemas["contact-form"].fields)};
    links: ${fieldType(schemas["icon-links"].items)};
    ${Object.entries(sharedFields)
      .map(([key, fields]) => `${key}: { ${properties(fields)} };`)
      .join("\n")}
  }`;
  return {
    inputs: `Includes<${shared}, ${paths.map((path) => JSON.stringify(path)).join(" | ")}>`,
    blocks: Object.fromEntries(
      Array.from(templates, ([template, types]) => [
        template,
        types.map(blockType).join(" | "),
      ]),
    ),
  };
};

await runIfMain(import.meta.url, () => {
  process.stdout.write(JSON.stringify(scopes()));
});
