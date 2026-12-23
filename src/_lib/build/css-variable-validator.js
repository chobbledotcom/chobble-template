import path from "node:path";
import {
  extractCssVariableUsages,
  isLiteralCssProperty,
  parseCssAst,
} from "#build/css-variables.js";
import { filter, map, pipe, sort } from "#utils/fp/array.js";
import { frozenSetFrom, setLacks } from "#utils/fp/set.js";
import { compareStringKeys } from "#utils/fp/sorting.js";

/** @param {import("postcss").AnyNode[]} nodes @returns {import("postcss").AnyNode[]} */
const flattenCssNodes = (nodes) =>
  nodes.flatMap((node) =>
    "nodes" in node && Array.isArray(node.nodes)
      ? [node, ...flattenCssNodes(node.nodes)]
      : [node],
  );

/**
 * Validate that all var(--name) references in compiled CSS have definitions.
 * @param {string} css
 * @param {string} inputPath
 */
const validateCssVariables = (css, inputPath) => {
  const nodes = flattenCssNodes(parseCssAst(css).nodes);
  const defined = frozenSetFrom(
    nodes.flatMap((node) =>
      node.type === "decl" && isLiteralCssProperty(node.prop)
        ? [node.prop]
        : [],
    ),
  );
  const used = frozenSetFrom(
    nodes.flatMap((node) => {
      const value =
        node.type === "atrule"
          ? node.params
          : node.type === "decl"
            ? node.value
            : "";
      return extractCssVariableUsages(value).map((usage) => usage.name);
    }),
  );

  const undefinedVars = pipe(
    filter(setLacks(defined)),
    sort(compareStringKeys),
  )([...used]);

  if (undefinedVars.length > 0) {
    throw new Error(
      [
        `SCSS build error: ${undefinedVars.length} undefined CSS variable(s) in ${path.basename(inputPath)}:`,
        ...pipe(map((v) => `  - ${v}`))(undefinedVars),
        "",
        "To fix:",
        "  1. Add the variable to :root in the appropriate SCSS file",
        "  2. Replace with an existing variable",
        "  3. Remove the var() reference",
      ].join("\n"),
    );
  }
};

export { validateCssVariables };
