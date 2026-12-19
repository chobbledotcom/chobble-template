import { Tokenizer, TokenKind, evalToken, Liquid as LiquidJs } from "liquidjs";
import { TemplatePath } from "@11ty/eleventy-utils";

import TemplateEngine from "./TemplateEngine.js";
import { augmentObject } from "./Util/ContextAugmenter.js";

export default class Liquid extends TemplateEngine {
	constructor(name, eleventyConfig) {
		super(name, eleventyConfig);
		this.liquidOptions = this.config.liquidOptions;
		this.liquidLib = new LiquidJs({
			root: [this.dirs.includes, this.dirs.input],
			extname: ".liquid",
			strictFilters: true,
			jsTruthy: true,
			...this.liquidOptions,
		});
		this.setEngineLib(this.liquidLib);
		for (const [name, filter] of Object.entries(this.config.liquidFilters)) {
			this.liquidLib.registerFilter(name, Liquid.wrapFilter(filter));
		}
		for (const [name, shortcode] of Object.entries(this.config.liquidShortcodes)) {
			this.liquidLib.registerTag(name, Liquid.shortcode(shortcode));
		}
	}

	get cacheable() {
		return true;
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

	// Don’t return a boolean if permalink is a function (see TemplateContent->renderPermalink)
	/** @returns {boolean|undefined} */
	permalinkNeedsCompilation(str) {
		if (typeof str === "string") {
			return this.needsCompilation(str);
		}
	}

	needsCompilation(str) {
		let options = this.liquidLib.options;

		return (
			str.indexOf(options.tagDelimiterLeft) !== -1 ||
			str.indexOf(options.outputDelimiterLeft) !== -1
		);
	}

	async compile(str, inputPath) {
		let engine = this.liquidLib;
		let liquidOptions = this.liquidOptions;
		let tmplReady = engine.parse(str, inputPath);

		// Required for relative includes
		let options = {};
		if (!inputPath || inputPath === "liquid" || inputPath === "md") {
			// do nothing
		} else {
			options.root = [TemplatePath.getDirFromFilePath(inputPath)];
		}

		return async function (data) {
			let tmpl = await tmplReady;

			options.globals = Object.assign(
				{
					page: data?.page,
					eleventy: data?.eleventy,
					buildawesome: data?.buildawesome,
					collections: data?.collections,
				},
				liquidOptions?.globals,
			);

			return engine.render(tmpl, data, options);
		};
	}
}
