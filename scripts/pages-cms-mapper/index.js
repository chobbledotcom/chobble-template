import { createMessageConnection } from "vscode-jsonrpc/node.js";
import YAML from "yaml";

/**
 * A field as parsed from .pages.yml.
 * @typedef {Object} YmlField
 * @property {string} name
 * @property {string} [type]
 * @property {string} [label]
 * @property {boolean} [required]
 * @property {boolean} [list]
 * @property {YmlField[]} [fields]
 * @property {string} [component]
 */

/** @typedef {{ code: number, messageText: string, start: number, length: number }} Diagnostic */
/** @typedef {{ interfaces: string[], generatedNames: Set<string>, diagnostics: Diagnostic[] }} TypeOutput */

/** @returns {TypeOutput} */
const newTypeOutput = () => ({
  interfaces: [],
  generatedNames: new Set(),
  diagnostics: [],
});

/** @type {Record<string, string>} */
const SCALAR_TYPE_MAP = {
  string: "string",
  number: "number",
  boolean: "boolean",
  date: "string", // Dates come as ISO strings
  object: "Record<string, unknown>", // An object with no declared fields
  image: "string",
  code: "string",
  "rich-text": "string", // Rich text is a markdown/HTML string
  reference: "string", // References store paths as strings
};

/**
 * Map a PagesCMS field type to a TypeScript type. Object types with
 * declared fields get their own interface before this is reached; an
 * unrecognised type fails the generation loudly rather than emitting
 * a silent `unknown`.
 * @param {YmlField} field
 * @param {TypeOutput} output
 */
const mapFieldType = (field, output) => {
  if (field.type && Object.hasOwn(SCALAR_TYPE_MAP, field.type)) {
    return SCALAR_TYPE_MAP[field.type];
  }
  output.diagnostics.push({
    code: 1,
    messageText: `No TypeScript mapping for field "${field.name}" of type "${field.type}"`,
    start: 0,
    length: 0,
  });
  // The compiler rejects the entire module when diagnostics are present.
  return "never";
};

/**
 * Generate an interface name from a field name
 * e.g., "image_cards" -> "PagesCMSImageCard"
 * @param {string} fieldName
 */
const generateInterfaceName = (fieldName) => {
  const singular = fieldName
    .replace(/s$/, "")
    .split("_")
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join("");

  return `PagesCMS${singular}`;
};

/**
 * Check if a field is a nested object type
 * @param {YmlField} field
 */
const isNestedObjectType = (field) => field.type === "object" && field.fields;

/**
 * Generate interface name for a nested type
 * @param {string} parentName
 * @param {string} fieldName
 */
const generateNestedInterfaceName = (parentName, fieldName) => {
  const capitalizedName =
    fieldName.charAt(0).toUpperCase() + fieldName.slice(1);
  return `${parentName}${capitalizedName.replace(/s$/, "")}`;
};

/**
 * Get the TypeScript type for a subfield, processing nested objects if needed
 * @param {YmlField} subField
 * @param {string} parentInterfaceName
 * @param {TypeOutput} output
 * @returns {string}
 */
const getSubfieldType = (subField, parentInterfaceName, output) => {
  if (!isNestedObjectType(subField)) {
    return mapFieldType(subField, output);
  }

  const nestedName = generateNestedInterfaceName(
    parentInterfaceName,
    subField.name,
  );
  if (!output.generatedNames.has(nestedName)) {
    registerType(subField, nestedName, output);
  }
  return subField.list ? `${nestedName}[]` : nestedName;
};

/**
 * Extract the properties for a single object-type field
 * @param {YmlField} field
 * @param {string} interfaceName
 * @param {TypeOutput} output
 */
const extractObjectFields = (field, interfaceName, output) => {
  if (!field.fields) {
    throw new Error(`Object field "${field.name}" has no fields to type`);
  }
  return field.fields.map((subField) => ({
    name: subField.name,
    type: getSubfieldType(subField, interfaceName, output),
    required: subField.required === true,
    label: subField.label,
  }));
};

/**
 * Generate the TypeScript source for one interface
 * @param {string} interfaceName
 * @param {Array<{ name: string, type: string, required: boolean, label?: string }>} properties
 */
const generateObjectTypeCode = (interfaceName, properties) => {
  const lines = [`export interface ${interfaceName} {`];

  for (const prop of properties) {
    if (prop.label) lines.push(`  /** ${prop.label} */`);
    lines.push(`  ${prop.name}${prop.required ? "" : "?"}: ${prop.type};`);
  }

  lines.push("}");
  return lines.join("\n");
};

/**
 * Generate an interface for an object field and record it in the output.
 * The name is claimed before descending into subfields so re-entrant
 * nesting can never recurse forever.
 * @param {YmlField} field
 * @param {string} interfaceName
 * @param {TypeOutput} output
 */
const registerType = (field, interfaceName, output) => {
  output.generatedNames.add(interfaceName);
  const properties = extractObjectFields(field, interfaceName, output);
  output.interfaces.push(generateObjectTypeCode(interfaceName, properties));
};

/**
 * Resolve a component reference in a field using the components map
 * @param {YmlField} field
 * @param {Record<string, object>} components
 * @returns {YmlField}
 */
const resolveComponentRef = (field, components) => {
  if (!field.component) return field;
  const componentDef = components[field.component];
  if (!componentDef) return field;
  const { component: _c, ...fieldProps } = field;
  return { ...componentDef, ...fieldProps };
};

/**
 * Resolve all component references in a fields array, recursively
 * @param {YmlField[]} fields
 * @param {Record<string, object>} components
 * @returns {YmlField[]}
 */
const resolveFields = (fields, components) =>
  fields.map((field) => {
    const resolved = resolveComponentRef(field, components);
    if (resolved.fields) {
      return {
        ...resolved,
        fields: resolveFields(resolved.fields, components),
      };
    }
    return resolved;
  });

/**
 * Generate an interface for a top-level object field, once per field name
 * @param {YmlField} field
 * @param {TypeOutput} output
 */
const registerTopLevelField = (field, output) => {
  if (!isNestedObjectType(field) || output.generatedNames.has(field.name)) {
    return;
  }
  output.generatedNames.add(field.name);
  registerType(field, generateInterfaceName(field.name), output);
};

/**
 * Generate interfaces for every object-typed field across the config
 * @param {any} config
 * @returns {TypeOutput}
 */
const extractAllTypes = (config) => {
  const output = newTypeOutput();
  if (!Array.isArray(config?.content)) {
    output.diagnostics.push({
      code: 2,
      messageText: "Expected a PagesCMS content section",
      start: 0,
      length: 0,
    });
    return output;
  }
  const components = "components" in config ? config.components : {};

  for (const item of config.content) {
    const fields = item.fields ? resolveFields(item.fields, components) : [];
    for (const field of fields) {
      registerTopLevelField(field, output);
    }
  }

  return output;
};

/** @param {{ content: string }} request */
const transform = ({ content }) => {
  const document = YAML.parseDocument(content);
  if (document.errors.length) {
    const diagnostics = document.errors.map(
      ({ message, pos: [start, end] }) => ({
        code: 3,
        messageText: message,
        start,
        // YAML can highlight a missing token one character beyond EOF.
        length: Math.min(end, content.length) - start,
      }),
    );
    return { extension: ".ts", text: "", diagnostics };
  }
  const { interfaces, diagnostics } = extractAllTypes(document.toJS());
  return { extension: ".ts", text: interfaces.join("\n\n"), diagnostics };
};

const connection = createMessageConnection(process.stdin, process.stdout);
connection.onRequest("initialize", () => ({
  positionEncoding: "utf-16",
  diagnosticSource: "pages-cms",
}));
connection.onRequest("openProject", () => ({}));
connection.onRequest("transform", transform);
connection.onRequest("closeProject", () => null);
connection.listen();
