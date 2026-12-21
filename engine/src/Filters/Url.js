import { posix as path } from "node:path";
import { rewriteUrls } from "../Util/HtmlUrls.js";

function urlFilter(url, pathPrefix) {
	if (!url || !url.startsWith("/") || url.startsWith("//")) return url;
	// Only the pathname belongs to the filesystem-style join. A query or
	// fragment may itself contain a URL, including significant double slashes.
	const boundary = url.search(/[?#]/);
	const pathname = boundary < 0 ? url : url.slice(0, boundary);
	const suffix = boundary < 0 ? "" : url.slice(boundary);
	const root = path.join("/", pathPrefix, "/");
	if (pathname.startsWith(root) || pathname === root.slice(0, -1)) return url;
	return path.join(root, pathname) + suffix;
}

// Resolve against the unprefixed post first, so ../, query-only links and
// fragments all point at the right page even in an external feed reader.
function absoluteUrl(value, base, pathPrefix) {
	if (URL.canParse(value)) return value;
	const url = new URL(value, base);
	if (!value.startsWith("//")) url.pathname = urlFilter(url.pathname, pathPrefix);
	return url.href;
}

export function configureUrls(config) {
	const { pathPrefix } = config;
	const prefix = (url) => urlFilter(url, pathPrefix);
	config.addFilter("url", prefix);
	config.addFilter("htmlBaseUrl", (url, base) => absoluteUrl(url, base, pathPrefix));
	config.addFilter("transformWithHtmlBase", (html, base, pageUrl) => {
		const post = new URL(pageUrl, base);
		return rewriteUrls(html, (url) => absoluteUrl(url, post, pathPrefix));
	});

	if (pathPrefix === "/") return;
	config.addTransform("chobble/path-prefix", (html, outputPath) =>
		outputPath.endsWith(".html") ? rewriteUrls(html, prefix) : html,
	);
}
