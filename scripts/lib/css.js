import {
  extractCssVariableUsages,
  isLiteralCssProperty,
  parseCssAst,
} from "#build/css-variables.js";
import { diagnostic } from "#scripts/lib/liquid.js";
import { flatten } from "#scripts/lib/liquid-expressions.js";

/** @typedef {import("#scripts/lib/liquid-parts.js").Part} Part */
/** @typedef {{ raw: string, scss?: string }} RawValue */

/** @param {string} name @param {number} start @param {number} length @returns {Part} */
const propertySpan = (name, start, length) => ({
  text: JSON.stringify(name),
  start,
  length,
  kind: 1,
});

// postcss-scss turns // comments into longer /* ... */ comments. References
// keep their column, but the starts of subsequent lines move.
/** @param {RawValue | undefined} source @param {number} index */
const scssIndex = (source, index) => {
  if (!source?.scss) return index;
  let css = 0;
  let scss = 0;
  while (css < index) {
    const end = source.raw.indexOf("\n", css);
    if (end < 0 || end >= index) break;
    css = end + 1;
    scss = source.scss.indexOf("\n", scss) + 1;
  }
  return scss + index - css;
};

/** @param {string} value @param {RawValue | undefined} source
 * @param {number} offset @param {Part[]} uses */
const checkValue = (value, source, offset, uses) => {
  const raw = source ? source.raw : value;
  for (const ref of extractCssVariableUsages(raw, true)) {
    uses.push(
      "$css(",
      propertySpan(ref.name, offset + scssIndex(source, ref.index), ref.length),
      ");\n",
    );
  }
};

/** @param {string} content */
const parseStyles = async (content) => parseCssAst(content);

/** @param {Awaited<ReturnType<typeof parseStyles>>} root
 * @param {Part[]} uses @returns {Part[]} */
const styleParts = (root, uses) => {
  const declarations = new Map();
  root.walk((node) => {
    if (node.type === "atrule") {
      const start = node.positionBy().offset + 1 + node.name.length;
      checkValue(
        node.params,
        node.raws.params,
        start + node.raw("afterName").length,
        uses,
      );
      return;
    }
    if (node.type !== "decl") return;
    const { prop, value, raws } = node;
    const start = node.positionBy().offset;
    if (isLiteralCssProperty(prop))
      declarations.set(prop, [
        propertySpan(prop, start, prop.length),
        ": true;\n",
      ]);
    checkValue(
      value,
      raws.value,
      start + prop.length + node.raw("between").length,
      uses,
    );
  });
  return [
    "export {}; declare global { interface ChobbleCssProperties {\n",
    Array.from(declarations.values()),
    "} }\ndeclare function $css(name: keyof ChobbleCssProperties): void;\n",
    uses,
  ];
};

// TypeScript merges declarations across project files without a second
// stylesheet inventory, disk reads or generated types.
/** @param {string} content @param {import("#scripts/lib/liquid-parts.js").Targets} targets */
export const transformCss = async (content, targets) => {
  const root = await parseStyles(content).catch((error) => {
    if (error.name !== "CssSyntaxError") throw error;
    return diagnostic(error.reason, error.input.offset, 1);
  });
  if ("diagnostics" in root) return root;
  return flatten(styleParts(root, []), targets);
};
