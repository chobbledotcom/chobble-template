import slugify from "@sindresorhus/slugify";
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
	config.addFilter("log", (input, ...messages) => {
		console.log(input, ...messages);
		return input;
	});
}
