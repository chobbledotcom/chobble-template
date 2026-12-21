import { isPlainObject } from "../Data/Merge.js";
import TemplateRender from "../TemplateRender.js";
import { ProxyWrap } from "../Util/Objects/ProxyWrap.js";

export default function RenderPlugin(config) {
	// A collection item must render with its own page, language and collections,
	// not those of the template embedding it.
	config.addAsyncFilter("renderFile", (file, data) =>
		config.extensionMap.liquid.liquidLib.renderFile(file, data),
	);

	config.addAsyncFilter("renderContent", async function (content, templateLang, data = {}) {
		if (typeof templateLang !== "string") {
			data = templateLang;
			templateLang = false;
		}
		templateLang ||= this.page.templateSyntax;

		// An explicit "md" uses the site's amended Markdown engine without Liquid preprocessing.
		const renderer = new TemplateRender(templateLang, config.extensionMap);
		const render = await renderer.compile(content, renderer.getEnginesList(templateLang));

		if (!isPlainObject(data)) {
			data = { _: data };
		}
		if (isPlainObject(this.data)) {
			return render(ProxyWrap(data, this.data));
		}
		data.page = this.page;
		data.eleventy = this.eleventy;
		return render(data);
	});
}
