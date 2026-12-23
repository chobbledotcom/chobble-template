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

/** @typedef {YmlField & { type: "object", fields: YmlField[] }} ObjectField */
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
    .replace(/(?<!s)s$/, "")
    .split("_")
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join("");

  return `PagesCMS${singular}`;
};

/**
 * @param {YmlField} field
 * @returns {field is ObjectField}
 */
const isNestedObjectType = (field) => field.type === "object" && !!field.fields;

/**
 * Generate interface name for a nested type
 * @param {string} parentName
 * @param {string} fieldName
 */
const generateNestedInterfaceName = (parentName, fieldName) => {
  const capitalizedName =
    fieldName.charAt(0).toUpperCase() + fieldName.slice(1);
  return `${parentName}${capitalizedName.replace(/(?<!s)s$/, "")}`;
};

/**
 * Get the type of one value, registering nested objects if needed.
 * @param {YmlField} subField
 * @param {string} parentInterfaceName
 * @param {TypeOutput} output
 * @returns {string}
 */
const getElementType = (subField, parentInterfaceName, output) => {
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
  return nestedName;
};

/**
 * Generate an interface for an object field and record it in the output.
 * The name is claimed before descending into subfields so re-entrant
 * nesting can never recurse forever.
 * @param {ObjectField} field
 * @param {string} interfaceName
 * @param {TypeOutput} output
 */
const registerType = (field, interfaceName, output) => {
  output.generatedNames.add(interfaceName);
  const lines = [`export interface ${interfaceName} {`];
  for (const prop of field.fields) {
    const type = getElementType(prop, interfaceName, output);
    const optional = prop.required === true ? "" : "?";
    if (prop.label) lines.push(`  /** ${prop.label} */`);
    lines.push(`  ${prop.name}${optional}: ${type}${prop.list ? "[]" : ""};`);
  }
  lines.push("}");
  output.interfaces.push(lines.join("\n"));
};

/**
 * Resolve components before emitting interfaces. Malformed nested fields
 * must surface as schema diagnostics, not internal mapper errors.
 * @param {YmlField[]} fields
 * @param {Record<string, object> | undefined} components
 * @param {TypeOutput} output
 * @returns {YmlField[]}
 */
const resolveFields = (fields, components, output) => {
  /** @param {string} messageText */
  const invalid = (messageText) => {
    output.diagnostics.push({ code: 4, messageText, start: 0, length: 0 });
    return [];
  };
  if (!Array.isArray(fields)) return invalid("Expected a list of CMS fields");
  if (fields.some((field) => typeof field?.name !== "string"))
    return invalid("Expected a field name");
  /** @param {YmlField} field */
  const resolveCmsComponent = (field) => {
    const { component } = field;
    if (!component) return field;
    if (components && Object.hasOwn(components, component))
      return { ...components[component], ...field };
  };
  return fields.flatMap((field) => {
    const resolved = resolveCmsComponent(field);
    if (!resolved) return invalid(`Unknown CMS component "${field.component}"`);
    if (resolved.fields === undefined) return [resolved];
    return [
      {
        ...resolved,
        fields: resolveFields(resolved.fields, components, output),
      },
    ];
  });
};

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
 * @param {unknown} value
 * @returns {value is Record<string, object>}
 */
const isObjectRecord = (value) =>
  Boolean(value) && typeof value === "object" && !Array.isArray(value);

/**
 * @param {unknown} config
 * @returns {Record<string, object> | undefined}
 */
const getComponents = (config) => {
  if (!isObjectRecord(config) || !("components" in config)) return undefined;
  return isObjectRecord(config.components) ? config.components : undefined;
};

/**
 * @param {unknown} config
 * @returns {unknown}
 */
const getContent = (config) =>
  isObjectRecord(config) && "content" in config ? config.content : undefined;

/**
 * Generate interfaces for every object-typed field across the config
 * @param {unknown} config
 * @returns {TypeOutput}
 */
const extractAllTypes = (config) => {
  const output = newTypeOutput();
  const content = getContent(config);
  if (!Array.isArray(content)) {
    output.diagnostics.push({
      code: 2,
      messageText: "Expected a PagesCMS content section",
      start: 0,
      length: 0,
    });
    return output;
  }
  const components = getComponents(config);

  for (const item of content) {
    if (item?.fields === undefined) continue;
    const fields = resolveFields(item.fields, components, output);
    for (const field of fields) {
      registerTopLevelField(field, output);
    }
  }

  return output;
};

/** @param {string} content */
export const transformPages = (content) => {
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
