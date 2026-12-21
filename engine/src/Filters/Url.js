import { posix as path } from "node:path";

export default function urlFilter(url, pathPrefix) {
	url ||= "";
	if (URL.canParse(url) || (url.startsWith("//") && url !== "//")) return url;
	if (typeof pathPrefix !== "string") throw new Error("pathPrefix (String) is required in the `url` filter.");

	const normalized = path.normalize(url);
	if (!normalized.startsWith("/")) return normalized;
	const root = path.join("/", pathPrefix);
	if (normalized === "/" || normalized === root) return path.join(root, "/");
	return path.join(root, normalized);
}
