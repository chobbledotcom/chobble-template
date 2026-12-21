import urls from "@11ty/posthtml-urls";
import posthtml from "posthtml";
import urlFilter from "../Filters/Url.js";
import { posix as path } from "node:path";

function addPathPrefixToUrl(url, pathPrefix, base) {
	const u = new URL(url, base);

	// Add pathPrefix **after** url is transformed using base
	if (pathPrefix) {
		u.pathname = path.join(pathPrefix, u.pathname);
	}
	return u.toString();
}

// pathprefix is only used when overrideBase is a full URL
function transformUrl(url, base, pathPrefix, pageUrl) {
	if (url === false) {
		throw new Error("Cannot link to a page with `permalink: false` in the HTML `<base>` plugin.");
	}

	// full URL, return as-is
	if (URL.canParse(url)) {
		return url;
	}

	// Not a full URL, but with a full base URL
	// e.g. relative urls like "subdir/", "../subdir", "./subdir"
	if (URL.canParse(base)) {
		// convert relative paths to absolute path first using pageUrl
		if (pageUrl && !url.startsWith("/")) {
			let urlObj = new URL(url, `http://example.com${pageUrl}`);
			url = urlObj.pathname + (urlObj.hash || "");
		}

		return addPathPrefixToUrl(url, pathPrefix, base);
	}

	// Not a full URL, nor a full base URL (call the built-in `url` filter)
	return urlFilter(url, base);
}

function rewriteUrls(base, pathPrefix, pageUrl) {
	return urls({
		eachURL: (url) => transformUrl(url.trim(), base, pathPrefix, pageUrl),
	});
}

export default function HtmlBasePlugin(eleventyConfig) {
	const { pathPrefix } = eleventyConfig;
	eleventyConfig.addFilter("addPathPrefixToFullUrl", function (url) {
		return addPathPrefixToUrl(url, eleventyConfig.pathPrefix);
	});

	// Apply to one URL
	eleventyConfig.addFilter(
		"htmlBaseUrl",

		/** @this {object} */
		function (url, baseOverride, pageUrlOverride) {
			let base = baseOverride || pathPrefix;

			// Do nothing with a default base
			if (base === "/") {
				return url;
			}

			return transformUrl(url, base, pathPrefix, pageUrlOverride || this.page?.url);
		},
	);

	// Apply to a block of HTML
	eleventyConfig.addAsyncFilter(
		"transformWithHtmlBase",

		/** @this {object} */
		async function (content, baseOverride, pageUrlOverride) {
			const base = baseOverride || pathPrefix;
			if (base === "/") return content;
			const plugin = rewriteUrls(base, pathPrefix, pageUrlOverride || this.page?.url);
			return (await posthtml().use(plugin).process(content)).html;
		},
	);

	// Rewrite generated URLs after the site's HTML and image plugins.
	eleventyConfig.htmlTransformer.addPosthtmlPlugin(
		"html",
		({ baseHref, url }) => rewriteUrls(baseHref || pathPrefix, pathPrefix, url),
		{
			priority: -2,
			enabled: ({ baseHref }) => Boolean(baseHref) || pathPrefix !== "/",
		},
	);
}
