import HtmlBasePlugin from "../Plugins/HtmlBasePlugin.js";

/** @param {string} name */
export function resolvePlugin(name) {
	if (name === "@11ty/eleventy/html-base-plugin") {
		return HtmlBasePlugin;
	}
	if (name === "@11ty/eleventy/render-plugin") {
		return import("../Plugins/RenderPlugin.js").then((plugin) => plugin.default);
	}

	throw new Error(`Unknown plugin "${name}" passed to resolvePlugin.`);
}
