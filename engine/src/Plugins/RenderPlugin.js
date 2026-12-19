import { isPlainObject } from "@11ty/eleventy-utils";
import TemplateRender from "../TemplateRender.js";
import { ProxyWrap } from "../Util/Objects/ProxyWrap.js";

export default function RenderPlugin(config) {
	let extensionMap;
	config.on("buildawesome.extensionmap", (map) => {
		extensionMap = map;
	});

	config.addAsyncFilter("renderContent", async function (content, templateLang, data = {}) {
		if (typeof templateLang !== "string") {
			data = templateLang;
			templateLang = false;
		}
		templateLang ||= this.page.templateSyntax;

		// An explicit "md" uses the site's amended Markdown engine without Liquid preprocessing.
		const renderer = new TemplateRender(templateLang, extensionMap);
		const render = await renderer.compile(content, renderer.getEnginesList(templateLang));

		if (!isPlainObject(data)) {
			data = { _: data };
		}
		if (isPlainObject(this.data)) {
			return render(ProxyWrap(data, this.data));
		}
		data.page = this.page;
		data.eleventy = this.eleventy;
		data.buildawesome = this.buildawesome;
		return render(data);
	});
}
