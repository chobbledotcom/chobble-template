import { posix as path } from "node:path";
import { rewriteUrls } from "#engine/util/html-urls.js";
import { normalizePathPrefix } from "#engine/util/path-normalizer.js";

/**
 * @param {string} url
 * @param {string} root
 */
function urlFilter(url, root) {
  if (!url?.startsWith("/") || url.startsWith("//")) return url;
  // Only the pathname belongs to the filesystem-style join. A query or
  // fragment may itself contain a URL, including significant double slashes.
  const boundary = url.search(/[?#]/);
  const pathname = boundary < 0 ? url : url.slice(0, boundary);
  const suffix = boundary < 0 ? "" : url.slice(boundary);
  if (pathname.startsWith(root) || pathname === root.slice(0, -1)) return url;
  return path.join(root, pathname) + suffix;
}

// Resolve against the unprefixed post first, so ../, query-only links and
// fragments all point at the right page even in an external feed reader.
/**
 * @param {string} value
 * @param {string | URL} base
 * @param {(url: string) => string} prefix
 */
function absoluteUrl(value, base, prefix) {
  if (URL.canParse(value)) return value;
  const url = new URL(value, base);
  if (!value.startsWith("//")) url.pathname = prefix(url.pathname);
  return url.href;
}

/** @param {import("#engine/user-config.js").default} config */
export function configureUrls(config) {
  const root = normalizePathPrefix(config.pathPrefix);
  /** @param {string} url */
  const prefix = (url) => urlFilter(url, root);
  config.addFilter("url", prefix);
  config.addFilter(
    "htmlBaseUrl",
    /** @param {string} url @param {string} base */
    (url, base) => absoluteUrl(url, base, prefix),
  );
  config.addFilter(
    "transformWithHtmlBase",
    /** @param {string} html @param {string} base @param {string} pageUrl */
    (html, base, pageUrl) => {
      const post = new URL(pageUrl, base);
      return rewriteUrls(html, (url) => absoluteUrl(url, post, prefix));
    },
  );

  if (root !== "/") config.prefixHtml = (html) => rewriteUrls(html, prefix);
}
