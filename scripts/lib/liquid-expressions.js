import {
  evalQuotedToken,
  Filter,
  TypeGuards as is,
  ParseError,
} from "liquidjs";

/**
 * Keep source locations on fragments until the final traversal. Filter chains
 * reverse the order of their names in TS, so input offsets aren't monotonic.
 * @typedef {import("liquidjs").Token} Token
 * @typedef {import("liquidjs").Value | import("liquidjs").FilteredValueToken} Value
 * @typedef {import("#scripts/lib/liquid-parts.js").Span} Span
 * @typedef {import("#scripts/lib/liquid-parts.js").Target} Target
 * @typedef {import("#scripts/lib/liquid-parts.js").Targets} Targets
 * @typedef {import("#scripts/lib/liquid-parts.js").Part} Part
 * @typedef {(name: string) => string | undefined} Locals
 */

/** @param {Token} token @param {string} [text] @returns {Span} */
export const span = (token, text = token.getText()) => ({
  text,
  start: token.begin,
  length: token.size(),
  kind: text === token.getText() ? 0 : 1,
});

/** @param {Span} part @param {import("#scripts/lib/liquid-parts.js").Offset} offset
 * @param {number} position */
const sourceMapping = (part, offset, position) => {
  const start = offset(part.start);
  const length = offset(part.start + part.length) - start;
  // YAML escapes or folding can change the token's source width.
  const kind = length === part.length ? part.kind : 1;
  return [position, part.text.length, start, length, kind];
};

/** @typedef {{ text: string, mappings: number[][], used: Set<Target> }} Projection */

/** @param {Projection} output @param {Span} part @param {import("#scripts/lib/liquid-parts.js").Offset} offset */
const appendSpan = (output, part, offset) => {
  if (part.target) {
    output.used.add(part.target);
    output.text += `$check${part.target}(`;
  }
  output.mappings.push(sourceMapping(part, offset, output.text.length));
  output.text += part.text;
  if (part.target) output.text += ")";
};

/** @param {Projection} output
 * @param {Part} part @param {import("#scripts/lib/liquid-parts.js").Offset} offset @returns {void} */
const appendPart = (output, part, offset) => {
  if (Array.isArray(part)) {
    for (const child of part) appendPart(output, child, offset);
    return;
  }
  if (typeof part === "string") {
    output.text += part;
    return;
  }
  if ("parts" in part) return appendPart(output, part.parts, part.offset);
  appendSpan(output, part, offset);
};

/** @returns {Projection} */
const startProjection = () => ({ text: "", mappings: [], used: new Set() });

// Declare a union just once, and only in files using this kind of reference.
/** @param {Part} parts @param {Targets} targets */
export const flatten = (parts, targets) => {
  const output = startProjection();
  appendPart(output, parts, (index) => index);
  for (const kind of output.used) {
    output.text += `\ntype $${kind} = ${targets[kind]};\ndeclare function $check${kind}<T extends $${kind}>(value: T): T;\n`;
  }
  return { text: output.text, mappings: output.mappings, extension: ".ts" };
};

/** @param {Token} prop */
const staticProperty = (prop) => {
  if (is.isWordToken(prop)) return prop.content;
  if (is.isQuotedToken(prop)) return evalQuotedToken(prop);
};

/** @param {Part} base @param {Token} prop @param {Locals} locals @returns {Part} */
const access = (base, prop, locals) => {
  if (is.isPropertyAccessToken(prop))
    return ["$lookup(", base, ",", operand(prop, locals), ")"];
  const key = staticProperty(prop);
  if (key === undefined) return [base, "?.[", operand(prop, locals), "]"];
  if (key === "size") return [span(prop, "$size"), "(", base, ")"];
  if (key === "first" || key === "last") {
    return [span(prop, "$edge"), "(", base, ",", JSON.stringify(key), ")"];
  }
  return [base, "?.", span(prop, member(key))];
};

/** @param {string} name */
export const member = (name) =>
  /^[a-zA-Z_$][\w$]*$/.test(name) ? name : `[${JSON.stringify(name)}]`;

/** @param {import("liquidjs").PropertyAccessToken} token @param {Locals} locals
 * @param {import("liquidjs").PropertyAccessToken["props"]} [props] @returns {Part} */
const property = (token, locals, props = token.props) => {
  const { variable } = token;
  const root = props[0];
  const path = variable ? props : props.slice(1);
  const base = variable ? operand(variable, locals) : reference(root, locals);
  return path.reduce((value, prop) => access(value, prop, locals), base);
};

/** @param {Token} token @param {Locals} locals @returns {Part} */
const reference = (token, locals) => {
  if (!is.isWordToken(token)) return access("$scope", token, locals);
  const local = locals(token.content);
  return local
    ? span(token, local)
    : span(token, `$scope?.${member(token.content)}`);
};

/** @param {Token} token @param {Locals} locals @param {Target} [target] @returns {Part} */
export const operand = (token, locals, target) => {
  if (is.isPropertyAccessToken(token)) return property(token, locals);
  if (is.isQuotedToken(token))
    return { ...span(token, JSON.stringify(evalQuotedToken(token))), target };
  if (is.isNumberToken(token))
    return span(token, String(Number(token.getText())));
  if (is.isLiteralToken(token)) return span(token, literal(token.literal));
  if (is.isFilteredValueToken(token)) return expression(token, locals);
  if (is.isRangeToken(token))
    return [
      "$range(",
      operand(token.lhs, locals),
      ",",
      operand(token.rhs, locals),
      ")",
    ];
  throw new ParseError(new Error("Unsupported Liquid operand"), token);
};

/** @param {string} key */
const literal = (key) => {
  if (key === "nil" || key === "null") return "undefined";
  if (key === "empty" || key === "blank") return `$${key}`;
  return key;
};

/** @param {Part} part */
const isBlankLiteral = (part) =>
  typeof part === "object" && "text" in part && part.text === "$blank";

/** @param {string} op @param {Part} left @param {Part} right @returns {Part | undefined} */
const blankGuard = (op, left, right) => {
  if (op !== "==" && op !== "!=") return;
  if (!isBlankLiteral(left) && !isBlankLiteral(right)) return;
  return [
    op === "!=" ? "!" : "",
    "$isBlank(",
    isBlankLiteral(left) ? right : left,
    ")",
  ];
};

/** @param {Token} token @param {string} op @param {Part} left @param {Part} right @returns {Part} */
const binary = (token, op, left, right) => {
  if (op === "contains") return ["$contains(", left, ",", right, ")"];
  const guard = blankGuard(op, left, right);
  if (guard) return guard;
  const operator = op === "and" ? "&&" : op === "or" ? "||" : op;
  const result = ["(", left, " ", span(token, operator), " ", right, ")"];
  // Liquid returns booleans, not operands. Double negation preserves narrowing.
  return operator === op ? result : ["!!", result];
};

/** Liquid idiom `list.size > 0` establishes that an optional list exists.
 * @param {Token[]} tokens @param {number} end @param {Locals} locals @returns {Part | undefined} */
const sizeGuard = (tokens, end, locals) => {
  const list = tokens[end - 2];
  const limit = tokens[end - 1];
  if (!is.isPropertyAccessToken(list) || limit.getText() !== "0") return;
  const key = list.props.at(-1);
  if (list.props.length < 2 || key?.getText() !== "size") return;
  return [
    span(key, "$hasEntries"),
    "(",
    property(list, locals, list.props.slice(0, -1)),
    ")",
  ];
};

/** Reconstruct LiquidJS's operator grouping, not JavaScript precedence.
 * @param {Token[]} tokens @param {Locals} locals */
const initial = (tokens, locals) => {
  let index = tokens.length;
  /** @returns {Part} */
  const read = () => {
    const token = tokens[--index];
    if (!is.isOperatorToken(token)) return operand(token, locals);
    const op = token.operator;
    const guard = op === ">" && sizeGuard(tokens, index, locals);
    if (guard) {
      index -= 2;
      return guard;
    }
    const right = read();
    if (op === "not") return ["!(", right, ")"];
    return binary(token, op, read(), right);
  };
  return read();
};

/** @type {Map<string, Target>} */
const filterTargets = new Map([
  ["fileInfo", "Download"],
  ["normalizeImageUrl", "Image"],
  ["snippet_blocks", "Snippet"],
  ["renderFile", "RenderFile"],
]);

/** @param {Value} value @param {Locals} locals @returns {Part} */
export const expression = (value, locals) => {
  const tokens = value.initial.postfix;
  const target =
    value.filters.length && filterTargets.get(value.filters[0].name);
  let result =
    target && tokens.length === 1 && is.isQuotedToken(tokens[0])
      ? operand(tokens[0], locals, target)
      : initial(tokens, locals);
  for (const filter of value.filters) {
    // LiquidJS keeps the source token private on compiled Filter instances.
    const token =
      filter instanceof Filter ? Reflect.get(filter, "token") : filter;
    const args = filter.args.map((arg) => {
      if (!Array.isArray(arg)) return [",", operand(arg, locals)];
      if (!arg[1])
        throw new ParseError(new Error("Missing filter argument"), token);
      return [",[", JSON.stringify(arg[0]), ",", operand(arg[1], locals), "]"];
    });
    const call = {
      ...span(token, `$filters?.${member(filter.name)}`),
      length: filter.name.length,
    };
    result = [call, "(", result, args, ")"];
  }
  return result;
};
