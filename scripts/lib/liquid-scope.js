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

/** @param {Field} field @param {boolean} [authored] @returns {string} */
const valueType = ({ type, fields }, authored = false) => {
  if (fields) return `{ ${properties(fields, authored)} }`;
  if (type === "number" || type === "boolean") return type;
  if (["string", "markdown", "image", "reference"].includes(type)) {
    return "string";
  }
  throw new Error(`No Liquid type for block field of type "${type}"`);
};

/** @param {Field} field @param {boolean} [authored] */
const fieldType = (field, authored = false) => {
  const value = valueType(field, authored);
  const item = field.allowPipeDelimitedItems
    ? pipeItem(value, authored)
    : value;
  return field.list ? `Array<${item}>` : item;
};

/** @param {string} value @param {boolean} authored */
const pipeItem = (value, authored) =>
  authored ? `${value} | \`\${string}|\${string}\`` : `PipeDelimited<${value}>`;

/** @param {Record<string, Field>} fields @param {boolean} [authored] @returns {string} */
const properties = (fields, authored = false) =>
  Object.entries(fields)
    .map(([name, field]) => {
      // Defaults are applied before rendering, including false and empty strings.
      const optional = !field.required && (authored || !("default" in field));
      const nullable = authored && optional ? " | null" : "";
      return `${JSON.stringify(name)}${optional ? "?" : ""}: ${fieldType(field, authored)}${nullable};`;
    })
    .join(" ");

/** @param {string} type @param {boolean} authored */
const blockType = (type, authored) => {
  const fields = { ...CONTAINER_FIELDS, ...schemas[type] };
  return `{ type: ${JSON.stringify(type)}; ${properties(fields, authored)} }`;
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
    authored: Object.fromEntries(
      Object.keys(schemas).map((type) => [type, blockType(type, true)]),
    ),
    blocks: Object.fromEntries(
      Array.from(templates, ([template, types]) => [
        template,
        types.map((type) => blockType(type, false)).join(" | "),
      ]),
    ),
  };
};

await runIfMain(import.meta.url, () => {
  process.stdout.write(JSON.stringify(scopes()));
});
