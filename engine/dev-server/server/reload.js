import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";

const clientPath = "/.11ty/reload-client.js";
/** @type {Buffer | undefined} */
let client;
/** @type {string | undefined} */
let script;

/** @param {string} pathname */
export function reloadAsset(pathname) {
  if (pathname !== clientPath) return;
  if (!client) {
    client = readFileSync(
      new URL("../client/reload-client.js", import.meta.url),
    );
  }
  return client;
}

/** @param {string} html */
export function injectReload(html) {
  if (!script) {
    const asset = reloadAsset(clientPath);
    if (!asset) throw new Error("Missing reload client asset.");
    const hash = createHash("sha512").update(asset).digest("base64");
    script = `<script type="module" integrity="sha512-${hash}" src="${clientPath}"></script>`;
  }
  // Put the module after any import map. In-progress documents may omit the head.
  const end = html.search(/<\/(?:head|body|html)\s*>/i);
  return end === -1
    ? html + script
    : html.slice(0, end) + script + html.slice(end);
}
