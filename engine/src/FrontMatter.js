// Adapted from @11ty/gray-matter 2.1.0 and gray-matter 4.0.3 (MIT, engine/LICENSE).
import { parse, stringify } from "yaml";
import { isPlainObject } from "./Data/Merge.js";

export function splitFrontMatter(source) {
  const normalized = source.charCodeAt(0) === 0xfeff ? source.slice(1) : source;
  if (!normalized.startsWith("---") || normalized[3] === "-") {
    return { content: normalized };
  }

  // A fence occupies the whole line. Consume its newline, not any subsequent
  // blank lines, and keep the opening newline for parser line numbers.
  const first = normalized.indexOf("\n");
  const close = /\n---[ \t]*(?:\r?\n|$)/.exec(normalized);
  if (!close) throw new Error("Missing closing --- for front matter");
  return {
    language: normalized.slice(3, first).trim().toLowerCase(),
    header: normalized.slice(first, close.index),
    content: normalized.slice(close.index + close[0].length),
  };
}

const readDefaultYaml = (header) => parse(header.replace(/\r\n|\r/g, "\n"));

function isYamlLanguage(language) {
  return !language || language === "yaml" || language === "yml";
}

function isEmptyYaml(data, header) {
  return (
    data === undefined || (data === null && !/^[ \t]*[^#\s]/m.test(header))
  );
}

function assertMapping(data) {
  if (!isPlainObject(data)) {
    throw new Error("Front matter must be a mapping of field names to values");
  }
  return data;
}

export function parseFrontMatterData(
  language,
  header,
  readYaml = readDefaultYaml,
) {
  if (header === undefined) return {};
  if (isYamlLanguage(language)) {
    const data = readYaml(header);
    // YAML parsers return undefined/null for blank or comment-only input.
    return isEmptyYaml(data, header) ? {} : assertMapping(data);
  }
  if (language === "json") return assertMapping(JSON.parse(header));
  throw new Error(`Unsupported front matter language: ${language}`);
}

export function parseFrontMatter(source) {
  const { content, language, header } = splitFrontMatter(source);
  return { content, data: parseFrontMatterData(language, header) };
}

export function stringifyFrontMatter(content, data) {
  // The body is literal text, even when it starts with a Markdown rule.
  const body = content.endsWith("\n") ? content : `${content}\n`;
  return Object.keys(data).length
    ? `---\n${stringify(data)}---\n${body}`
    : body;
}
