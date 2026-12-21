// Adapted from @11ty/gray-matter 2.1.0 and gray-matter 4.0.3 (MIT, engine/LICENSE).
import { dump, load } from "js-yaml";
import { isPlainObject } from "./Data/Merge.js";

function split(source) {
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

function parseData(language, header) {
	if (header === undefined) return {};
	let data;
	if (!language || language === "yaml" || language === "yml") {
		data = load(header);
		// js-yaml returns undefined for blank input but null for comments.
		if (data === undefined || (data === null && !/^[ \t]*[^#\s]/m.test(header))) return {};
	} else if (language === "json") {
		data = JSON.parse(header);
	} else {
		throw new Error(`Unsupported front matter language: ${language}`);
	}
	if (!isPlainObject(data)) throw new Error("Front matter must be a mapping of field names to values");
	return data;
}

// Snippets, reviews and documentation are data, never executable templates.
export function parseFrontMatter(source) {
	const { content, language, header } = split(source);
	return { content, data: parseData(language, header) };
}

export function stringifyFrontMatter(content, data) {
	// The body is literal text, even when it starts with a Markdown rule.
	const body = content.endsWith("\n") ? content : `${content}\n`;
	return Object.keys(data).length ? `---\n${dump(data)}---\n${body}` : body;
}

export async function parseTemplate(source, inputPath) {
	const { content, language, header } = split(source);
	if (language !== "js" && language !== "javascript") {
		return { content, data: parseData(language, header) };
	}
	const { scriptData } = await import("./Engines/FrontMatter/JavaScript.js");
	const data = await scriptData(header, inputPath);
	// ESM namespace objects are read-only; tag normalization needs a writable copy.
	return { content, data: { ...data } };
}
