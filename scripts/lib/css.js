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

/** @param {import("postcss-value-parser").FunctionNode} node */
const variable = (node) => {
  const helper = node.value === "css-var";
  if (!helper && node.value !== "var") return;
  const token = node.nodes.find(
    (part) => part.type !== "comment" && part.type !== "space",
  );
  if (token?.type !== (helper ? "string" : "word")) return;
  const name = helper ? `--${token.value}` : token.value;
  if (literal.test(name))
    return {
      name,
      index: token.sourceIndex + Number(helper),
      length: token.value.length,
    };
};

/** @param {string} value @param {number} offset @param {Part[]} uses */
const checkValue = (value, offset, uses) => {
  parseValue(value).walk((node) => {
    if (node.type !== "function") return;
    const ref = variable(node);
    if (ref)
      uses.push(
        "$css(",
        propertySpan(ref.name, offset + ref.index, ref.length),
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
  root.walkDecls((decl) => {
    const { prop, value, raws } = decl;
    const start = decl.positionBy().offset;
    if (literal.test(prop)) {
      declarations.set(prop, [
        propertySpan(prop, start, prop.length),
        ": true;\n",
      ]);
    }
    // Normalized values lose inline comments and shift subsequent offsets.
    const raw = raws.value ? raws.value.raw : value;
    if (raw.includes("var("))
      checkValue(raw, start + prop.length + decl.raw("between").length, uses);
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
