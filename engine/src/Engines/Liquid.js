import { Tokenizer, TokenKind, evalToken, Liquid as LiquidJs } from "liquidjs";
import { TemplatePath } from "@11ty/eleventy-utils";

import { augmentObject } from "./Util/ContextAugmenter.js";

export default class Liquid {
	constructor(templateConfig) {
		const config = templateConfig.getConfig();
		const { includes, input } = templateConfig.directories;
		this.liquidOptions = config.liquidOptions;
		this.liquidLib = new LiquidJs({
			root: [includes, input],
			extname: ".liquid",
			strictFilters: true,
			jsTruthy: true,
			...this.liquidOptions,
		});
		for (const amend of config.libraryAmendments.liquid || []) {
			amend(this.liquidLib);
		}
		for (const [name, filter] of Object.entries(config.liquidFilters)) {
			this.liquidLib.registerFilter(name, Liquid.wrapFilter(filter));
		}
		for (const [name, shortcode] of Object.entries(config.liquidShortcodes)) {
			this.liquidLib.registerTag(name, Liquid.shortcode(shortcode));
		}
	}

	static wrapFilter(fn) {
		/**
		 * @this {object}
		 */
		return function (...args) {
			// TODO ArgumentHelper.wrapFilter(fn);

			// Set this.eleventy and this.page
			if (typeof this.context?.get === "function") {
				augmentObject(this, {
					source: this.context,
					getter: (key, context) => context.get([key]),

					lazy: this.context.strictVariables,
				});
			}

			// We *don’t* wrap this in an EleventyFilterError because Liquid has a better error message with line/column information in the template
			return fn.call(this, ...args);
		};
	}

	// Shortcodes
	static normalizeScope(context) {
		let obj = {};
		if (context) {
			obj.ctx = context; // Full context available on `ctx`

			// Set this.eleventy and this.page
			augmentObject(obj, {
				source: context,
				getter: (key, context) => context.get([key]),
				lazy: context.strictVariables,
			});
		}

		return obj;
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
				return yield fn.call(Liquid.normalizeScope(ctx), ...args);
			},
		};
	}

	parseForSymbols(str) {
		if (!str) {
			return [];
		}

		let tokenizer = new Tokenizer(str);
		/** @type {Array} */
		let tokens = tokenizer.readTopLevelTokens();
		let symbols = tokens
			.filter((token) => token.kind === TokenKind.Output)
			.map((token) => {
				// manually remove filters 😅
				return token.content.split("|").map((entry) => entry.trim())[0];
			});
		return symbols;
	}

	needsCompilation(str) {
		let options = this.liquidLib.options;

		return (
			str.indexOf(options.tagDelimiterLeft) !== -1 ||
			str.indexOf(options.outputDelimiterLeft) !== -1
		);
	}

	compile(str, inputPath) {
		const engine = this.liquidLib;
		const parsed = engine.parse(str, inputPath);
		const defaults = this.liquidOptions?.globals;
		const relative = inputPath && inputPath !== "liquid" && inputPath !== "md";
		const options = relative ? { root: [TemplatePath.getDirFromFilePath(inputPath)] } : {};

		// Compiled functions outlive a build. Never retain the previous page
		// or its collections in the options captured by this closure.
		return (data) => engine.render(parsed, data, {
			...options,
			globals: { page: data?.page, eleventy: data?.eleventy, collections: data?.collections, ...defaults },
		});
	}
}
