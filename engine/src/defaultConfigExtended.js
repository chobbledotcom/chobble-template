import slugify from "@sindresorhus/slugify";

import { HtmlTransformer } from "./Util/HtmlTransformer.js";
import MemoizeUtil from "./Util/MemoizeFunction.js";
import urlFilter from "./Filters/Url.js";

/**
 * @typedef {object} config
 * @property {addFilter} addFilter - Register a global filter.
 * @property {addTransform} addTransform - Add an Eleventy transform to postprocess template output
 * @property {htmlTransformer} htmlTransformer - HTML modification API
 */

/**
 * Extended default configuration object factory.
 *
 * @param {config} $config - Eleventy configuration object.
 */
export default function ($config) {
	const htmlTransformer = new HtmlTransformer();
	htmlTransformer.setUserConfig($config);
	$config.htmlTransformer = htmlTransformer;

	$config.addTransform("@11ty/eleventy/html-transformer", function (content) {
		return htmlTransformer.transformContent(this.outputPath, content, this);
	});

	$config.addFilter(
		"slugify",
		MemoizeUtil(
			function (str, options = {}) {
				options.decamelize ??= false;

				return slugify("" + str, options);
			},
			{ name: "slugify", bench: $config.benchmarkManager.get("Configuration") },
		),
	);

	$config.addFilter("url", (url, pathPrefixOverride) => {
		const pathPrefix =
			pathPrefixOverride && typeof pathPrefixOverride === "string"
				? pathPrefixOverride
				: this.getPathPrefix();

		return urlFilter(url, pathPrefix);
	});
}
