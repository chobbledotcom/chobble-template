import { Liquid, Tag, evalToken } from "liquidjs";
import { renderMarkdown } from "./Markdown.js";

// Liquid has already read the tag name. Read positional arguments once,
// without the named-argument pass Liquid applies to object-style tags.
function positionalArgs(tokenizer) {
	const args = [];
	for (let token = tokenizer.readValue(); token; token = tokenizer.readValue()) {
		args.push(token);
		tokenizer.skipBlank();
		if (tokenizer.peek() === ",") tokenizer.advance();
	}
	return args;
}

function shortcode(fn) {
	return class extends Tag {
		tokens = positionalArgs(this.tokenizer);

		*render(ctx) {
			const args = [];
			for (const token of this.tokens) args.push(yield evalToken(token, ctx));
			return yield fn(...args);
		}
	};
}

export function createLiquid(config) {
	const { includes, input } = config.directories;
	const liquid = new Liquid({
		root: [includes, input],
		extname: ".liquid",
		strictFilters: true,
		jsTruthy: true,
		cache: config.liquidCache,
	});
	// Feed entries render with the post's data, not the surrounding feed's.
	liquid.registerFilter("renderFile", (file, data) => liquid.renderFile(file, data));
	liquid.registerFilter("renderContent", (content, language) => {
		if (language !== "md") throw new Error(`Unsupported renderContent language: ${language}`);
		return renderMarkdown(content);
	});
	for (const [name, filter] of Object.entries(config.liquidFilters)) {
		liquid.registerFilter(name, filter);
	}
	for (const [name, fn] of Object.entries(config.liquidShortcodes)) {
		liquid.registerTag(name, shortcode(fn));
	}
	return liquid;
}
