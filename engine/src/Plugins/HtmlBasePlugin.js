import urlFilter from "../Filters/Url.js";
import { rewriteUrls } from "../Util/HtmlUrls.js";

// Resolve against the unprefixed post first, so ../, query-only links and
// fragments all point at the right page even in an external feed reader.
function absoluteUrl(value, base, pathPrefix) {
	if (URL.canParse(value)) return value;
	const url = new URL(value, base);
	if (!value.startsWith("//")) url.pathname = urlFilter(url.pathname, pathPrefix);
	return url.href;
}

export default function HtmlBasePlugin(config) {
	const { pathPrefix } = config;
	config.addFilter("htmlBaseUrl", (url, base) => absoluteUrl(url, base, pathPrefix));
	config.addFilter("transformWithHtmlBase", (html, base, pageUrl) => {
		const post = new URL(pageUrl, base);
		return rewriteUrls(html, (url) => absoluteUrl(url, post, pathPrefix));
	});

	// Plugins register after site transforms, including responsive image generation.
	if (pathPrefix === "/") return;
	const prefix = (url) => urlFilter(url, pathPrefix);
	config.addTransform("chobble/path-prefix", (html, outputPath) =>
		outputPath.endsWith(".html") ? rewriteUrls(html, prefix) : html,
	);
}
