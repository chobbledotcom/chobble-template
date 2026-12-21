import slugify from "@sindresorhus/slugify";
import { renderMarkdown } from "./Engines/Markdown.js";
import urlFilter from "./Filters/Url.js";
import memoize from "./Util/MemoizeFunction.js";

export default function registerDefaults(config) {
	config.addFilter(
		"slugify",
		memoize((str, options) => slugify(String(str), { decamelize: false, ...options })),
	);
	config.addFilter("url", (url, override) =>
		urlFilter(url, typeof override === "string" && override ? override : config.pathPrefix),
	);
	// Render embedded posts with their own page, language and collections.
	config.addFilter("renderFile", (file, data) =>
		config.extensionMap.liquid.liquidLib.renderFile(file, data),
	);
	// Authored Markdown is content, not another Liquid template.
	config.addFilter("renderContent", (content, language) => {
		if (language !== "md") throw new Error(`Unsupported renderContent language: ${language}`);
		return renderMarkdown(content);
	});
	config.addFilter("log", (input, ...messages) => {
		console.log(input, ...messages);
		return input;
	});
}
