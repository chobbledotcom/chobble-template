// Adapted from @11ty/gray-matter 2.1.0 and gray-matter 4.0.3 (MIT, engine/LICENSE).
import { parse, stringify } from "yaml";
import { isPlainObject } from "./Data/Merge.js";

export function splitFrontMatter(source) {
	if (source.charCodeAt(0) === 0xfeff) source = source.slice(1);
	if (!source.startsWith("---") || source[3] === "-") return { content: source };

	// A fence occupies the whole line. Consume its newline, not any subsequent
	// blank lines, and keep the opening newline for parser line numbers.
	const first = source.indexOf("\n");
	const close = /\n---[ \t]*(?:\r?\n|$)/.exec(source);
	if (!close) throw new Error("Missing closing --- for front matter");
	return {
		language: source.slice(3, first).trim().toLowerCase(),
		header: source.slice(first, close.index),
		content: source.slice(close.index + close[0].length),
	};
}

const readDefaultYaml = (header) => parse(header.replace(/\r\n|\r/g, "\n"));

export function parseFrontMatterData(language, header, readYaml = readDefaultYaml) {
	if (header === undefined) return {};
	let data;
	if (!language || language === "yaml" || language === "yml") {
		data = readYaml(header);
		// YAML parsers return undefined/null for blank or comment-only input.
		if (data === undefined || (data === null && !/^[ \t]*[^#\s]/m.test(header))) return {};
	} else if (language === "json") {
		data = JSON.parse(header);
	} else {
		throw new Error(`Unsupported front matter language: ${language}`);
	}
	if (!isPlainObject(data)) throw new Error("Front matter must be a mapping of field names to values");
	return data;
}

export function parseFrontMatter(source) {
	const { content, language, header } = splitFrontMatter(source);
	return { content, data: parseFrontMatterData(language, header) };
}

export function stringifyFrontMatter(content, data) {
	// The body is literal text, even when it starts with a Markdown rule.
	const body = content.endsWith("\n") ? content : `${content}\n`;
	return Object.keys(data).length ? `---\n${stringify(data)}---\n${body}` : body;
}
