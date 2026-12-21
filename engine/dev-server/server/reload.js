import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";

const clientPath = "/.11ty/reload-client.js";
let client;
let morphdom;
let script;

export function reloadAsset(pathname) {
	if (pathname === clientPath) {
		return client ??= readFileSync(new URL("../client/reload-client.js", import.meta.url));
	}
	if (pathname === "/.11ty/morphdom.js") {
		return morphdom ??= readFileSync(new URL(import.meta.resolve("morphdom/dist/morphdom-esm.js")));
	}
}

export function injectReload(html) {
	if (!script) {
		const hash = createHash("sha512").update(reloadAsset(clientPath)).digest("base64");
		script = `<script type="module" integrity="sha512-${hash}" src="${clientPath}"></script>`;
	}
	// Put the module after any import map. In-progress documents may omit the head.
	const end = html.search(/<\/(?:head|body|html)\s*>/i);
	return end === -1 ? html + script : html.slice(0, end) + script + html.slice(end);
}
