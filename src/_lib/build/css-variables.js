import scss from "postcss-scss";
import parseValue from "postcss-value-parser";
import { frozenObject } from "#utils/fp/object.js";

// Literal CSS custom properties: ASCII ident chars or non-ASCII Unicode
// characters. Rejects Sass interpolation (#{...}) and preserves case.
const LITERAL_PROPERTY = /^--(?:[\w-]|[^\p{ASCII}])+$/u;

/** @typedef {{ type: string, prefix: string, offset: number }} TargetSpec */
/** @typedef {{ name: string, index: number, length: number }} CssVariableUsage */

/** @type {Readonly<Record<string, TargetSpec>>} */
const CSS_TARGETS = frozenObject({
  var: { type: "word", prefix: "", offset: 0 },
});
/** @type {Readonly<Record<string, TargetSpec>>} */
const SASS_TARGETS = frozenObject({
  ...CSS_TARGETS,
  "css-var": { type: "string", prefix: "--", offset: 1 },
});

/** @param {string} name */
export const isLiteralCssProperty = (name) => LITERAL_PROPERTY.test(name);

/** @param {string} content */
export const parseCssAst = (content) => scss.parse(content);

/** @param {import("postcss-value-parser").Node[]} nodes @param {boolean} allowSassHelper @returns {CssVariableUsage[]} */
const collectUsages = (nodes, allowSassHelper) => {
  const targets = allowSassHelper ? SASS_TARGETS : CSS_TARGETS;
  /** @param {import("postcss-value-parser").FunctionNode} node */
  const firstArg = (node) => {
    const [token, next] = node.nodes.filter(
      (part) => part.type !== "comment" && part.type !== "space",
    );
    return !next || (next.type === "div" && next.value === ",")
      ? token
      : undefined;
  };
  /** @param {import("postcss-value-parser").FunctionNode} node */
  const readUsage = (node) => {
    const fn = node.value.toLowerCase();
    if (!Object.hasOwn(targets, fn)) return;
    const spec = targets[fn];
    const token = firstArg(node);
    if (token?.type !== spec.type) return;
    const name = `${spec.prefix}${token.value}`;
    if (!isLiteralCssProperty(name)) return;
    return {
      name,
      index: token.sourceIndex + spec.offset,
      length: token.value.length,
    };
  };
  return nodes.flatMap((node) => {
    if (node.type !== "function") return [];
    const ref = readUsage(node);
    const nested = collectUsages(node.nodes, allowSassHelper);
    return ref ? [ref, ...nested] : nested;
  });
};

/** Extract literal custom-property usages from a CSS declaration value or
 * at-rule parameter list. Matches `var()` case-insensitively, optionally
 * matches Sass `css-var()`, skips comments/strings, and preserves property case.
 * @param {string} raw
 * @param {boolean} [allowSassHelper] */
export const extractCssVariableUsages = (raw, allowSassHelper = false) =>
  /var\(/i.test(raw)
    ? collectUsages(parseValue(raw).nodes, allowSassHelper)
    : [];
