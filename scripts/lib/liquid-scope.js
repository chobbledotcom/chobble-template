/** Load the live block registry in a fresh process for each mapper project. */
import { runIfMain } from "#scripts/lib/is-main-module.js";
import { CONTAINER_FIELDS } from "#utils/block-schema/shared.js";
import { BLOCK_SCHEMAS, getBlockTemplate } from "#utils/block-schema.js";

/** @typedef {import("#scripts/customise-cms/blocks.js").BlockFieldSchema & { allowPipeDelimitedItems?: boolean }} Field */

// The field factories erase the types of nested field definitions to object.
const schemas = /** @type {Record<string, Record<string, Field>>} */ (
  BLOCK_SCHEMAS
);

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
  // These includes take individual fields from their parent blocks.
  const formField = valueType(schemas["contact-form"].fields);
  const links = fieldType(schemas["icon-links"].items);
  const templates = Map.groupBy(Object.keys(schemas), getBlockTemplate);
  return Object.fromEntries(
    Array.from(templates, ([template, types]) => [
      template,
      [
        'import type { Scope, Includes, PipeDelimited } from "#lib/types/liquid-scope.js";',
        `declare const $scope: Scope<${types.map(blockType).join(" | ")}>;`,
        `declare const $includes: Includes<${formField}, ${links}>;`,
      ].join("\n"),
    ]),
  );
};

await runIfMain(import.meta.url, () => {
  process.stdout.write(JSON.stringify(scopes()));
});
