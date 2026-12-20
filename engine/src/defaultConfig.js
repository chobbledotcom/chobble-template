import slugify from "@sindresorhus/slugify";
import urlFilter from "./Filters/Url.js";
import { HtmlTransformer } from "./Util/HtmlTransformer.js";
import memoize from "./Util/MemoizeFunction.js";
import { runTransforms } from "./Util/TransformsUtil.js";

export default function defaultConfig(config) {
	const htmlTransformer = new HtmlTransformer();
	config.htmlTransformer = htmlTransformer;
	config.addTransform("@11ty/eleventy/html-transformer", function (content) {
		return htmlTransformer.transformContent(content, this);
	});

	config.addFilter(
		"slugify",
		memoize((str, options) => slugify(String(str), { decamelize: false, ...options })),
	);
	config.addFilter("url", (url, override) =>
		urlFilter(url, typeof override === "string" && override ? override : config.pathPrefix),
	);
	config.addFilter("log", (input, ...messages) => {
		console.log(input, ...messages);
		return input;
	});
	config.addFilter("renderTransforms", function (content, page, baseHref) {
		return runTransforms(content, page || this.page, config.transforms, config.logger, baseHref);
	});

	return {
		pathPrefix: "/",
		keys: { layout: "layout", engineOverride: "templateEngineOverride" },
	};
}
