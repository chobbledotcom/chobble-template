import { Tokenizer, evalToken, Liquid as LiquidJs } from "liquidjs";
import { dirname } from "node:path";

export default class Liquid {
	constructor(config) {
		const { includes, input } = config.directories;
		this.liquidLib = new LiquidJs({
			root: [includes, input],
			extname: ".liquid",
			strictFilters: true,
			jsTruthy: true,
			cache: config.liquidCache,
		});
		for (const [name, filter] of Object.entries(config.liquidFilters)) {
			this.liquidLib.registerFilter(name, filter);
		}
		for (const [name, shortcode] of Object.entries(config.liquidShortcodes)) {
			this.liquidLib.registerTag(name, Liquid.shortcode(shortcode));
		}
	}

	static parseArguments(args) {
		let tokenizer = new Tokenizer(args);
		let parsedArgs = [];

		let value = tokenizer.readValue();
		while (value) {
			parsedArgs.push(value);
			tokenizer.skipBlank();
			if (tokenizer.peek() === ",") {
				tokenizer.advance();
			}
			value = tokenizer.readValue();
		}
		tokenizer.end();

		return parsedArgs;
	}

	static shortcode(fn) {
		return {
			parse(tagToken) {
				this.orderedArgs = Liquid.parseArguments(tagToken.args);
			},
			*render(ctx) {
				const args = [];
				for (const token of this.orderedArgs) {
					args.push(yield evalToken(token, ctx));
				}
				return yield fn(...args);
			},
		};
	}

	parseForSymbols(str) {
		if (!this.needsCompilation(str)) return [];
		return this.liquidLib.globalFullVariablesSync(str, { partials: false });
	}

	needsCompilation(str) {
		return str.includes("{%") || str.includes("{{");
	}

	compile(str, inputPath) {
		const engine = this.liquidLib;
		const parsed = engine.parse(str, inputPath);
		const root = [dirname(inputPath)];

		// Pagination variants share the parsed template, not the page globals.
		return (data) => engine.render(parsed, data, {
			root,
			globals: { page: data.page, eleventy: data.eleventy, collections: data.collections },
		});
	}
}
