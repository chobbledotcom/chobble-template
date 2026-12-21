import { posix as path } from "node:path";

export default function urlFilter(url, pathPrefix) {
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
