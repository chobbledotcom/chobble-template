import { posix } from "node:path";
import * as L from "liquidjs";
import {
  expression,
  member,
  operand,
  span,
} from "#scripts/lib/liquid-expressions.js";

/**
 * @typedef {import("liquidjs").Template} Template
 * @typedef {import("liquidjs").TagToken} TagToken
 * @typedef {import("#scripts/lib/liquid-expressions.js").Part} Part
 * @typedef {import("#scripts/lib/liquid-expressions.js").Locals} Locals
 * @typedef {{ locals: Locals, assigned: Map<string, string>, bindings: Map<string, string>, paths: ReadonlySet<string> }} Context
 */

export const prelude = `
import type { Filters, Shortcodes } from "#lib/types/liquid-calls.js";
declare const $filters: Filters, $shortcodes: Shortcodes;
declare const $empty: unknown, $blank: unknown;
declare function $isBlank(value: unknown): value is null | undefined | false | { readonly __blank: unique symbol };
declare const $continue: number;
declare const $forloop: { first: boolean; last: boolean; length: number; index: number; index0: number; rindex: number; rindex0: number };
declare function $size(value: string | readonly unknown[] | undefined): number;
declare function $size<T extends object>(value: T | undefined): "size" extends keyof T ? T["size"] : number;
declare function $hasEntries<T extends object | string>(value: T | undefined): value is T & {
  0: T extends readonly unknown[] | string ? T[0] : unknown;
};
declare function $initial<S, K extends string>(scope: S, key: K): K extends keyof S ? S[K] : undefined;
declare function $edge<T>(value: readonly [T, ...unknown[]], key: "first"): T;
declare function $edge<T>(value: readonly [...unknown[], T], key: "last"): T;
declare function $edge<T extends readonly unknown[]>(value: T | undefined, key: "first"): T[0] | undefined;
declare function $edge<T extends readonly unknown[]>(value: T | undefined, key: "last"):
  (T extends readonly [...unknown[], infer Last] ? Last : T[number]) | undefined;
declare function $edge<T, K extends keyof T>(value: T, key: K): T[K];
declare function $contains(value: unknown, needle: unknown): boolean;
declare function $range(from: number, to: number): number[];
declare function $lookup<T, K extends keyof NonNullable<T> | null | undefined>(object: T, key: K):
  T extends null | undefined ? undefined : K extends keyof T ? T[K] : undefined;
import type { ArrayEntry } from "#lib/types/liquid-scope.js";
type Entry<T> = T extends readonly unknown[] ? ArrayEntry<T> :
  T extends string ? T :
  T extends object ? { [K in keyof T]-?: [K, T[K]] }[keyof T] : never;
declare function $each<T extends object | string | null | undefined>(value: T): Entry<T>[];
type Args<K extends keyof Inputs> = Inputs[K] & Pick<typeof $scope, "site">;
type Calls<I extends keyof Inputs> = {
  literal<K extends I>(path: K, args: Args<NoInfer<K>>): void;
  dynamic<K extends string>(path: K, args: string extends K ? object : K extends I ? Args<K> : never): void;
};
declare const $include: Calls<keyof Inputs>, $embedded: Calls<Embedded>;
`;

// Shortcodes use the engine's positional (optionally comma-separated) syntax,
// not Liquid's named tag arguments. Never evaluate site code during analysis.
class Shortcode extends L.Tag {
  render() {
    throw new Error("Analysis-only Liquid tag cannot be rendered");
  }
}
// processLiquidStrings uses plain LiquidJS, without the site's shortcodes
// or filters. Report missing filters instead of silently ignoring them.
const blockParser = new L.Liquid({ strictFilters: true });
const parser = new L.Liquid({ jsTruthy: true });
parser.registerTag("image", Shortcode);
parser.registerTag("render_snippet", Shortcode);

/** @param {TagToken} token @param {Context} context @returns {Part} */
const shortcode = (token, { locals }) => {
  const { tokenizer, name, contentRange } = token;
  const start = token.input.indexOf(name, contentRange[0]);
  const call = {
    ...span(token, `$shortcodes.${name}`),
    start,
    length: name.length,
  };
  const args = [];
  let first = true;
  while (!tokenizer.end()) {
    const target = first && name === "image" ? "Image" : undefined;
    args.push(operand(tokenizer.readValueOrThrow(), locals, target), ",");
    first = false;
    tokenizer.skipBlank();
    if (tokenizer.peek() === ",") tokenizer.advance();
  }
  return [call, "(", args, ");\n"];
};

/** Spread inherited names first so explicit include arguments always win.
 * @param {Context} context */
const inherited = ({ assigned, bindings }) => {
  const locals = new Map([...assigned, ...bindings]);
  const values = Array.from(
    locals,
    ([key, value]) => `${member(key)}:${value}`,
  );
  return `...$scope,...{${values.join(",")}},`;
};

/** LiquidJS tries a relative path beside the caller before the two roots.
 * @param {L.QuotedToken} token @param {ReadonlySet<string>} paths */
const includePath = (token, paths) => {
  const name = L.evalQuotedToken(token);
  if (token.file && /^\.\.?\//.test(name)) {
    const local = posix.join(posix.dirname(token.file), name);
    if (paths.has(local)) return local;
  }
  return name;
};

/** IncludeTag drops the key positions. Reuse LiquidJS's tokenizer on the
 * original argument range so even a misspelled parameter is underlined.
 * @param {TagToken} token @param {Context} context @returns {Part} */
const include = (token, context) => {
  const { locals } = context;
  const end = token.contentRange[1];
  const input = new L.Tokenizer(token.input, undefined, token.file, [
    end - token.args.length,
    end,
  ]);
  const file = input.readValueOrThrow();
  const call = token.file ? "$include" : "$embedded";
  const literal = L.TypeGuards.isQuotedToken(file);
  const path = literal
    ? span(file, JSON.stringify(includePath(file, context.paths)))
    : operand(file, locals);
  const params = input
    .readHashes()
    .map(({ name, value }) => [
      span(name, member(name.content)),
      ":",
      value ? operand(value, locals) : "true",
      ",",
    ]);
  input.skipBlank();
  input.assert(input.end(), "Unsupported include argument");
  const method = literal ? "literal" : "dynamic";
  const args = [span(token, "{"), inherited(context), params, "}"];
  return [`${call}.${method}(`, path, ",", args, ");\n"];
};

/** @param {L.AssignTag | L.EchoTag} node */
const assignedValue = (node) => {
  const [value] = node.arguments();
  if (!(value instanceof L.Value))
    throw new L.ParseError(
      new Error("Expected a Liquid expression"),
      node.token,
    );
  return value;
};

/** Keep static include paths narrow when assigned to a mutable local.
 * @param {Part} value @returns {Part} */
const asConst = (value) => [value, " as const"];

/** @param {L.AssignTag | L.CaptureTag} node @param {Locals} locals @returns {Part} */
const assignmentValue = (node, locals) => {
  if (node instanceof L.CaptureTag) {
    const [part] = node.templates;
    return node.templates.length === 1 && L.TypeGuards.isHTMLToken(part.token)
      ? asConst(JSON.stringify(part.token.getContent()))
      : '"" as string';
  }
  const value = assignedValue(node);
  const { postfix } = value.initial;
  const result = expression(value, locals);
  return !value.filters.length &&
    postfix.length === 1 &&
    L.TypeGuards.isQuotedToken(postfix[0])
    ? asConst(result)
    : result;
};

/** Liquid assignments survive branches. Hoist the declaration, leaving the
 * assignment at its original control-flow location for TS narrowing.
 * @param {L.AssignTag | L.CaptureTag} node @param {Context} context @returns {Part} */
const assign = (node, context) => {
  const captured = node instanceof L.CaptureTag;
  const [id] = captured ? [node.identifier] : node.localScope();
  const name = id.content;
  const body = captured ? project(node.templates, context) : "";
  const value = assignmentValue(node, context.locals);
  const current = context.assigned.get(name);
  const local =
    current && current !== "$scope.block"
      ? current
      : `$local${context.assigned.size}`;
  context.assigned.set(name, local);
  return [body, span(id, local), " = ", value, ";\n"];
};

/** @param {L.ForTag} node @param {Context} context @returns {Part} */
const loop = (node, context) => {
  const items = `$items${node.token.begin}`;
  const item = `$item${node.token.begin}`;
  // LiquidJS pushes only the iteration bindings; assign and capture always
  // write to the bottom scope, even inside a nested loop.
  const bindings = new Map(context.bindings);
  bindings.set(node.variable, item);
  bindings.set("forloop", "$forloop");
  const inner = newContext(context.paths, context.assigned, bindings);
  // LiquidJS exposes the previous loop's offset only while evaluating modifiers.
  /** @param {string} name */
  const modifierLocal = (name) =>
    name === "continue" ? "$continue" : context.locals(name);
  const modifiers = Object.values(node.hash.hash).flatMap((val) =>
    val ? [operand(val, modifierLocal), ";\n"] : [],
  );
  return [
    modifiers,
    `const ${items} = $each(`,
    operand(node.collection, context.locals),
    ");\n",
    `if (${items}.length) { for (const ${item} of `,
    span(node.collection, items),
    ") {\n",
    project(node.templates, inner),
    "}} else {\n",
    project(node.elseTemplates, context),
    "}\n",
  ];
};

/** @param {L.CaseTag} node @param {Context} context @returns {Part} */
const cases = (node, context) => [
  "switch (",
  expression(node.value, context.locals),
  ") {\n",
  node.branches.map(({ values, templates }) => [
    values.map((v) => ["case ", operand(v, context.locals), ":\n"]),
    project(templates, context),
    "break;\n",
  ]),
  "default:\n",
  project(node.elseTemplates, context),
  "}\n",
];

/** @param {L.IfTag | L.UnlessTag} node @param {Context} context @returns {Part} */
const branches = (node, context) => [
  node.branches.map(({ value, templates }, i) => [
    i ? "else if (" : "if (",
    !i && node instanceof L.UnlessTag ? "!" : "",
    expression(value, context.locals),
    ") {\n",
    project(templates, context),
    "}\n",
  ]),
  node.elseTemplates
    ? ["else {\n", project(node.elseTemplates, context), "}\n"]
    : "",
];

/** @param {L.Tag} node @param {Context} context @returns {Part} */
const tag = (node, context) => {
  if (node instanceof L.BreakTag || node instanceof L.ContinueTag)
    return `${node.name};\n`;
  if (node instanceof L.LiquidTag) return project(node.templates, context);
  if (node instanceof L.IfTag || node instanceof L.UnlessTag)
    return branches(node, context);
  if (node instanceof L.CaseTag) return cases(node, context);
  if (node instanceof L.ForTag) return loop(node, context);
  throw new L.ParseError(
    new Error(`Unsupported Liquid tag: ${node.name}`),
    node.token,
  );
};

/** @param {Template} node @param {Context} context @returns {Part} */
const statement = (node, context) => {
  if (node instanceof L.Output)
    return [expression(node.value, context.locals), ";\n"];
  if (node instanceof L.EchoTag)
    return [expression(assignedValue(node), context.locals), ";\n"];
  if (node instanceof L.AssignTag || node instanceof L.CaptureTag)
    return assign(node, context);
  if (node instanceof Shortcode) return shortcode(node.token, context);
  if (node instanceof L.IncludeTag) return include(node.token, context);
  if (node instanceof L.Tag) return tag(node, context);
  return ""; // HTML text
};

/** @param {Template[]} nodes @param {Context} context @returns {Part[]} */
const project = (nodes, context) =>
  nodes
    .filter(
      (node) =>
        !(
          node instanceof L.CommentTag ||
          node instanceof L.RawTag ||
          node instanceof L.InlineCommentTag
        ),
    )
    .map((node) => statement(node, context));

/** Each runtime render gets fresh locals, including sibling block fields.
 * @param {import("#scripts/lib/liquid-parts.js").Fragment} fragment
 * @param {string | undefined} schema @param {string} file @param {ReadonlySet<string>} paths @returns {Promise<Part>} */
export const projectTemplate = async (
  { content, block, offset, field },
  schema,
  file,
  paths,
) => {
  const context = newContext(paths);
  // Keep the schema type until an actual assignment. An uninitialized let
  // loses it under noImplicitAny: false; spreading $scope loses split narrowing.
  if (schema) context.assigned.set("block", "$scope.block");
  const nodes = block
    ? blockParser.parse(content)
    : parser.parse(content, file);
  const body = project(nodes, context);
  const declarations = Array.from(context.assigned, ([key, name]) =>
    name === "$scope.block"
      ? ""
      : `let ${name}; ${name} = $initial($scope, ${JSON.stringify(key)});\n`,
  );
  // The computed field can read its own pre-computation value.
  const input =
    field === undefined
      ? ""
      : `const $scope = $input(${JSON.stringify(field)});\n`;
  return { parts: ["{\n", input, declarations, body, "}\n"], offset };
};

/** @param {ReadonlySet<string>} paths @param {Map<string, string>} [assigned] @param {Map<string, string>} [bindings] @returns {Context} */
const newContext = (paths, assigned = new Map(), bindings = new Map()) => ({
  paths,
  assigned,
  bindings,
  locals: (name) => bindings.get(name) || assigned.get(name),
});
