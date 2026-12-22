import scss from "postcss-scss";
import parseValue from "postcss-value-parser";
import { diagnostic } from "#scripts/lib/liquid.js";
import { flatten } from "#scripts/lib/liquid-expressions.js";

/** @typedef {import("#scripts/lib/liquid-parts.js").Part} Part */

/** @param {string} name @param {number} start @param {number} length @returns {Part} */
const propertySpan = (name, start, length) => ({
  text: JSON.stringify(name),
  start,
  length,
  kind: 1,
});

// Sass interpolation is validated on the compiled bundle instead.
const literal = /^--[\w-]+$/;

/** @param {import("postcss-value-parser").Node} part */
const significant = (part) => part.type !== "comment" && part.type !== "space";

// A string followed by a Sass operation is not a literal property name.
/** @param {import("postcss-value-parser").FunctionNode} node */
const firstArgument = (node) => {
  const token = node.nodes.find(significant);
  const end = node.nodes.find((part) => part !== token && significant(part));
  if (!end || (end.type === "div" && end.value === ",")) return token;
};

/** @param {import("postcss-value-parser").FunctionNode} node */
const variable = (node) => {
  const helper = node.value === "css-var";
  if (!helper && node.value !== "var") return;
  const token = firstArgument(node);
  if (token?.type !== (helper ? "string" : "word")) return;
  const name = helper ? `--${token.value}` : token.value;
  if (literal.test(name))
    return {
      name,
      index: token.sourceIndex + Number(helper),
      length: token.value.length,
    };
};

/** @typedef {{ raw: string, scss?: string }} RawValue */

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
  if (!raw.includes("var(")) return;
  parseValue(raw).walk((node) => {
    if (node.type !== "function") return;
    const ref = variable(node);
    if (ref)
      uses.push(
        "$css(",
        propertySpan(
          ref.name,
          offset + scssIndex(source, ref.index),
          ref.length,
        ),
        ");\n",
      );
  });
};

/** @param {string} content */
const parseStyles = async (content) => scss.parse(content);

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
    if (literal.test(prop))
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
