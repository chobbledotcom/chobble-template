export default function RenderPlugin(config) {
	// A collection item must render with its own page, language and collections,
	// not those of the template embedding it.
	config.addAsyncFilter("renderFile", (file, data) =>
		config.extensionMap.liquid.liquidLib.renderFile(file, data),
	);

	// Authored Markdown is content, not another Liquid template.
	config.addFilter("renderContent", (content, language) => {
		if (language !== "md") throw new Error(`Unsupported renderContent language: ${language}`);
		return config.extensionMap.markdown.render(content);
	});
}
