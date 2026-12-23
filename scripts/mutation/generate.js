/**
 * Mutation generation.
 *
 * Parses a source file with oxc-parser and walks the AST, emitting mutants for:
 *   - binary / logical / assignment OPERATORS — swapped via the operators.js tables
 *   - UNARY operators                         — `!x → x` (drop a guard), `-x ↔ +x`
 *   - UPDATE operators                        — `i++ ↔ i--`
 *   - boolean LITERALS                        — `true ↔ false`
 *   - side-effect STATEMENTS                  — `await persist(x); → ;`
 *
 * Each mutant is a source span [start, end) replaced by `replacement` (which
 * defaults to the displayed `newOperator`). The operator-swap strategy — locate
 * the span between `left.end` and `right.start` — is derived from Mutasaurus
 * (MIT); see LICENSE.mutasaurus.md.
 *
 * oxc-parser reports UTF-16 offsets, so the `start`/`end` indices splice the
 * JavaScript source string directly, even when it contains non-ASCII text.
 */

import { basename } from "node:path";
import { parseSync } from "oxc-parser";
import {
  assignmentOperators,
  assignmentOperatorsExhaustive,
  binaryOperators,
  binaryOperatorsExhaustive,
  logicalOperators,
  logicalOperatorsExhaustive,
} from "#scripts/mutation/operators.js";
import { flatMap } from "#utils/fp/array.js";

/**
 * @typedef {Object} AstNode
 * @property {string} [type]
 * @property {number} [start]
 * @property {number} [end]
 * @property {AstNode} [left]
 * @property {AstNode} [right]
 * @property {string} [operator]
 * @property {AstNode} [argument]
 * @property {boolean} [prefix]
 * @property {unknown} [value]
 * @property {AstNode} [expression]
 */

/**
 * @typedef {Object} Mutant
 * @property {number} column
 * @property {number} end
 * @property {number} line
 * @property {string} newOperator
 * @property {string} operator
 * @property {string | undefined} replacement
 * @property {number} start
 */

/**
 * @param {string} content
 * @param {number} index
 */
const lineColumnAt = (content, index) => {
  const lines = content.slice(0, index).split("\n");
  return { column: lines[lines.length - 1].length + 1, line: lines.length };
};

/**
 * Build a mutant for the span [start, end), resolving its line/column.
 * @param {string} content
 * @param {number} start
 * @param {number} end
 * @param {string} operator
 * @param {string} newOperator
 * @param {string} [replacement]
 * @returns {Mutant}
 */
const spanMutant = (
  content,
  start,
  end,
  operator,
  newOperator,
  replacement,
) => {
  const { column, line } = lineColumnAt(content, start);
  return { column, end, line, newOperator, operator, replacement, start };
};

// --- Binary / logical / assignment operators -----------------------------

/** @type {Record<string, [Record<string, string[]>, Record<string, string[]>]>} */
const MUTABLE_NODES = {
  AssignmentExpression: [assignmentOperators, assignmentOperatorsExhaustive],
  BinaryExpression: [binaryOperators, binaryOperatorsExhaustive],
  LogicalExpression: [logicalOperators, logicalOperatorsExhaustive],
};

/**
 * @param {AstNode} node
 * @param {string} content
 * @param {boolean} exhaustive
 */
const operatorMutants = (node, content, exhaustive) => {
  const tables = node.type ? MUTABLE_NODES[node.type] : undefined;
  const { left, operator, right } = node;
  if (!tables || !operator) return [];
  if (left?.end === undefined || right?.start === undefined) return [];
  const table = tables[exhaustive ? 1 : 0];
  const replacements = operator in table ? table[operator] : [];
  const leftEnd = left.end;
  const rightStart = right.start;
  return replacements.map((newOperator) =>
    spanMutant(content, leftEnd, rightStart, operator, newOperator),
  );
};

// --- Unary operators: `!x → x` (drop a guard), `-x ↔ +x` -----------------

/** @type {Record<string, Array<{ newOperator: string, replacement: string }>>} */
const UNARY_MUTATIONS = {
  "-": [{ newOperator: "+", replacement: "+" }],
  "!": [{ newOperator: "∅", replacement: "" }],
  "+": [{ newOperator: "-", replacement: "-" }],
};

/**
 * @param {AstNode} node
 * @param {string} content
 */
const unaryMutants = (node, content) => {
  const { argument, operator, start } = node;
  if (operator === undefined || start === undefined) return [];
  if (argument?.start === undefined) return [];
  // A prefix unary operator occupies [node.start, argument.start).
  const unaryMutations =
    operator in UNARY_MUTATIONS ? UNARY_MUTATIONS[operator] : [];
  const argStart = argument.start;
  return unaryMutations.map((m) =>
    spanMutant(
      content,
      start,
      argStart,
      operator,
      m.newOperator,
      m.replacement,
    ),
  );
};

// --- Update operators: `i++ ↔ i--` ---------------------------------------

/**
 * @param {AstNode | undefined} node
 * @returns {node is AstNode & { start: number, end: number }}
 */
const hasSpan = (node) =>
  node !== undefined && node.start !== undefined && node.end !== undefined;

/**
 * @param {AstNode} node
 * @param {string} content
 */
const updateMutants = (node, content) => {
  const { argument, operator, prefix } = node;
  // An UpdateExpression always carries argument/operator/start/end; this guard
  // is pure defence against a malformed node.
  if (!hasSpan(node) || !hasSpan(argument) || !operator) return [];
  const flipped = operator === "++" ? "--" : "++";
  // Prefix occupies [node.start, argument.start); postfix [argument.end, node.end).
  const [opStart, opEnd] = prefix
    ? [node.start, argument.start]
    : [argument.end, node.end];
  return [spanMutant(content, opStart, opEnd, operator, flipped, flipped)];
};

// --- Boolean literals: `true ↔ false` ------------------------------------

/**
 * @param {AstNode} node
 * @param {string} content
 */
const booleanMutants = (node, content) => {
  if (typeof node.value !== "boolean" || !hasSpan(node)) {
    return [];
  }
  const to = String(!node.value);
  return [
    spanMutant(content, node.start, node.end, String(node.value), to, to),
  ];
};

// --- Side-effect statement removal: `await persist(x); → ;` ---------------

const REMOVABLE_EXPRESSIONS = new Set(["AwaitExpression", "CallExpression"]);

/**
 * @param {AstNode} node
 * @param {string} content
 */
const statementRemovalMutants = (node, content) => {
  const { expression } = node;
  if (
    !expression?.type ||
    !REMOVABLE_EXPRESSIONS.has(expression.type) ||
    !hasSpan(node)
  ) {
    return [];
  }
  // Use the full statement text as the operator so each removed-statement
  // mutant has a unique, stable key (truncating it could collide distinct
  // statements at the same position or let a stale ignore entry keep matching).
  const text = content.slice(node.start, node.end).replace(/\s+/g, " ").trim();
  // Replace with an empty statement — valid even as a braceless if/for/while body.
  return [spanMutant(content, node.start, node.end, text, "(removed)", ";")];
};

// --- Dispatch + entry point ----------------------------------------------

/**
 * @param {string} content
 * @param {boolean} exhaustive
 * @returns {(node: AstNode) => Mutant[]}
 */
const mutantsForNode = (content, exhaustive) => (node) => {
  switch (node.type) {
    case "AssignmentExpression":
    case "BinaryExpression":
    case "LogicalExpression":
      return operatorMutants(node, content, exhaustive);
    case "UnaryExpression":
      return unaryMutants(node, content);
    case "UpdateExpression":
      return updateMutants(node, content);
    case "Literal":
      return booleanMutants(node, content);
    case "ExpressionStatement":
      return statementRemovalMutants(node, content);
    default:
      return [];
  }
};

/**
 * Fields whose value is a TypeScript type rather than runtime code. Crossing one
 * enters type context, and nothing runtime lives below a type, so the flag
 * sticks. Keying on the field (not the node's type) means runtime code carried
 * by TS-prefixed nodes is still mutated — e.g. `enum E { A = 1 + 2 }`,
 * `constructor(private x = build())`, and the operand of `x as T`.
 */
const TYPE_FIELDS = new Set([
  "returnType",
  "superTypeArguments",
  "typeAnnotation",
  "typeArguments",
  "typeParameters",
]);

/**
 * Depth-first stream of every typed node, tagged with whether it sits inside a
 * TypeScript type. A type is erased at runtime, so mutating it (e.g. the `true`
 * in `{ ok: true }`) is always an equivalent no-op — those nodes are skipped.
 */
/**
 * @param {unknown} value
 * @param {boolean} inType
 * @returns {Generator<{ inType: boolean, node: AstNode }>}
 */
function* walkChild(value, inType) {
  if (Array.isArray(value)) {
    for (const child of value) yield* walk(child, inType);
  } else if (value && typeof value === "object") {
    yield* walk(value, inType);
  }
}

/**
 * @param {unknown} value
 * @returns {value is AstNode}
 */
const isAstNode = (value) =>
  value !== null &&
  typeof value === "object" &&
  "type" in value &&
  typeof value.type === "string";

/**
 * @param {unknown} node
 * @param {boolean} [inType]
 * @returns {Generator<{ inType: boolean, node: AstNode }>}
 */
function* walk(node, inType = false) {
  if (!node || typeof node !== "object") return;
  if (isAstNode(node)) yield { inType, node };
  for (const [key, value] of Object.entries(node)) {
    yield* walkChild(value, inType || TYPE_FIELDS.has(key));
  }
}

/**
 * Whether the source still parses — a mutant that breaks parsing is stillborn.
 * @param {string} fileName
 * @param {string} source
 */
const parses = (fileName, source) =>
  parseSync(fileName, source).errors.length === 0;

/**
 * Generate every mutant for a source file's contents.
 * @param {string} content
 * @param {string} filePath
 * @param {boolean} exhaustive
 * @returns {Mutant[]}
 */
export const generateMutants = (content, filePath, exhaustive) => {
  const fileName = basename(filePath);
  const { program } = parseSync(fileName, content);
  const mutate = mutantsForNode(content, exhaustive);
  const candidates = flatMap((entry) =>
    entry.inType ? [] : mutate(entry.node),
  )([...walk(program)]);
  // Drop stillborn mutants whose mutated source no longer parses (e.g.
  // `[a] += arr` from a destructuring `=`, or dropping `!` from a leading-`!`
  // IIFE). They can never run, so `vitest` would fail to compile and miscount
  // them as killed — inflating the score rather than measuring test quality.
  return candidates.filter((mutant) =>
    parses(fileName, applyMutant(content, mutant)),
  );
};

/**
 * Apply a mutant to the original source, returning the mutated source.
 * @param {string} content
 * @param {Mutant} mutant
 */
export const applyMutant = (content, mutant) =>
  `${content.slice(0, mutant.start)} ${
    mutant.replacement === undefined ? mutant.newOperator : mutant.replacement
  } ${content.slice(mutant.end)}`;
