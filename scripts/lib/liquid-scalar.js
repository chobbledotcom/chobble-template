/**
 * @typedef {import("yaml").Scalar<string>} StringScalar
 * @typedef {(index: number, raw: number) => void} Mark
 * @typedef {(index: number) => number} Offset
 */

/** Only store changes to the source displacement. Liquid can request spans
 * out of order (for example, when projecting a chain of filters).
 * @param {number} start */
const offsetTable = (start) => {
  const runs = [{ index: 0, delta: start }];
  /** @param {number} index @param {number} raw */
  const mark = (index, raw) => {
    const delta = start + raw - index;
    const last = runs[runs.length - 1];
    if (last.index === index) last.delta = delta;
    else if (last.delta !== delta) runs.push({ index, delta });
  };
  /** @param {number} index */
  const offset = (index) => {
    let low = 0;
    let high = runs.length;
    while (low + 1 < high) {
      const mid = Math.floor((low + high) / 2);
      if (runs[mid].index <= index) low = mid;
      else high = mid;
    }
    return index + runs[low].delta;
  };
  return { mark, offset };
};

/** @param {import("yaml").CST.BlockScalar} token @param {string} source */
const blockIndent = (token, source) => {
  const first = /^ *[^ \r\n]/m.exec(token.source);
  if (!first) return Number.POSITIVE_INFINITY;
  const flag = source[token.offset + 1];
  const digit = flag === "-" || flag === "+" ? source[token.offset + 2] : flag;
  return Number(digit) ? token.indent + Number(digit) : first[0].length - 1;
};

/** A folded break contributes a space, a newline or nothing. The decoded
 * value tells us which, including at more-indented lines and the chomp point.
 * @param {string} raw @param {string} value @param {number} indent @param {Mark} mark */
const blockOffsets = (raw, value, indent, mark) => {
  let index = 0;
  let end = 0;
  for (const line of raw.matchAll(/( *)([^\n]*?)(?:\r?\n|$)/g)) {
    if (index === value.length) break;
    const trim = Math.min(indent, line[1].length);
    mark(index, line.index + trim);
    index += line[1].length - trim + line[2].length;
    if (index === value.length) return;
    index += Number(value[index] === " " || value[index] === "\n");
    end = line.index + line[0].length;
  }
  mark(index, end);
};

/** @param {StringScalar["type"]} type */
const flowPattern = (type) => {
  if (type === "QUOTE_DOUBLE")
    return /\\(?:\r?\n[ \t]*|x.{2}|u.{4}|U.{8}|.)|\r?\n[ \t]*/g;
  if (type === "QUOTE_SINGLE") return /''|\r?\n[ \t]*/g;
  return /\r?\n[ \t]*/g;
};

/** @param {string} raw @param {number} from @param {number} to */
const trimLine = (raw, from, to) => {
  let end = to;
  while (end > from && (raw[end - 1] === " " || raw[end - 1] === "\t")) end--;
  return end;
};

/** @param {string} text @param {number} index @param {number} pos @param {Mark} mark */
const flowWidth = (text, index, pos, mark) => {
  if (text.startsWith("\\\n") || text.startsWith("\\\r\n")) return 0;
  if (text.startsWith("\\U") && Number.parseInt(text.slice(2), 16) > 0xffff) {
    mark(index + 1, pos);
    return 2;
  }
  return 1;
};

/** @param {string} raw @param {number} pos @param {number} previous */
const countBreaks = (raw, pos, previous) => {
  if (raw[pos] !== "\r" && raw[pos] !== "\n") return 0;
  return previous + 1;
};

/** @param {string} raw @param {StringScalar["type"]} type @param {Mark} mark */
const flowOffsets = (raw, type, mark) => {
  let from = 0;
  let index = 0;
  let breaks = 0;
  for (const match of raw.matchAll(flowPattern(type))) {
    const pos = match.index;
    breaks = countBreaks(raw, pos, pos === from ? breaks : 0);
    index += (breaks ? trimLine(raw, from, pos) : pos) - from;
    mark(index, pos);
    // One break folds to a space; N consecutive breaks yield N - 1 newlines.
    if (breaks !== 2) index += flowWidth(match[0], index, pos, mark);
    from = pos + match[0].length;
    mark(index, from);
  }
};

/** Map UTF-16 offsets in a decoded YAML string to the original document.
 * @param {StringScalar} node @param {string} source @returns {Offset} */
export const scalarOffset = (node, source) => {
  if (!node.range || !node.srcToken)
    throw new Error("Expected a parsed YAML scalar with source tokens");
  const [begin, end] = node.range;
  const token = node.srcToken;
  if (token.type === "block-scalar") {
    const table = offsetTable(end - token.source.length);
    blockOffsets(
      token.source,
      node.value,
      blockIndent(token, source),
      table.mark,
    );
    return table.offset;
  }
  const quote = Number(node.type !== "PLAIN");
  const start = begin + quote;
  if (end - quote - start === node.value.length)
    return (index) => start + index;
  const table = offsetTable(start);
  flowOffsets(source.slice(start, end - quote), node.type, table.mark);
  return table.offset;
};
