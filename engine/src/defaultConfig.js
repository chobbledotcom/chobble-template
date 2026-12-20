import slugify from "@sindresorhus/slugify";
import urlFilter from "./Filters/Url.js";
import { HtmlTransformer } from "./Util/HtmlTransformer.js";
import MemoizeUtil from "./Util/MemoizeFunction.js";
import TransformsUtil from "./Util/TransformsUtil.js";

export default function defaultConfig(config) {
	const htmlTransformer = new HtmlTransformer();
	htmlTransformer.setUserConfig(config);
	config.htmlTransformer = htmlTransformer;
	config.addTransform("@11ty/eleventy/html-transformer", function (content) {
		return htmlTransformer.transformContent(this.outputPath, content, this);
	});

	config.addFilter(
		"slugify",
		MemoizeUtil(
			(str, options = {}) => slugify(String(str), { decamelize: false, ...options }),
			{ name: "slugify", bench: config.benchmarkManager.get("Configuration") },
		),
	);
	config.addFilter("url", (url, override) =>
		urlFilter(url, typeof override === "string" && override ? override : config.pathPrefix),
	);
	config.addFilter("log", (input, ...messages) => {
		console.log(input, ...messages);
		return input;
	});
	config.addFilter("renderTransforms", async function (content, page, baseHrefOverride) {
		return TransformsUtil.runAll(content, page || this.page, config.transforms, {
			baseHrefOverride,
			logger: config.logger,
		});
	});

	return {
		pathPrefix: "/",
		keys: { layout: "layout", engineOverride: "templateEngineOverride" },
	};
}
