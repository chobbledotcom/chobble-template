import { evalToken, Liquid, Tag } from "liquidjs";
import { renderMarkdown } from "#engine/engines/markdown.js";
import { readPositionalArgs } from "#engine/util/liquid-value.js";

/** @type {() => unknown[]} */
const emptyArgs = () => [];

/**
 * @param {(...args: never[]) => unknown} fn
 * @param {unknown[]} args
 */
const invokeShortcode = (fn, args) => fn(.../** @type {never[]} */ (args));

/** @param {(...args: never[]) => unknown} fn */
function createShortcodeTag(fn) {
  return class extends Tag {
    /**
     * Liquid has already read the tag name. Read positional arguments once,
     * without the named-argument pass Liquid applies to object-style tags.
     */
    tokens = readPositionalArgs(this.tokenizer, () =>
      this.tokenizer.readValue(),
    );

    /**
     * @param {import("liquidjs").Context} ctx
     * @returns {Generator<unknown, unknown, unknown>}
     */
    *render(ctx) {
      let args = emptyArgs();
      for (const token of this.tokens) {
        args = [...args, yield evalToken(token, ctx)];
      }
      return yield invokeShortcode(fn, args);
    }
  };
}

/** @param {unknown} fn */
const asLiquidFilter = (fn) =>
  /** @type {Parameters<Liquid["registerFilter"]>[1]} */ (fn);

/**
 * @param {Liquid} liquid
 * @param {string} name
 * @param {unknown} filter
 */
const registerTypedFilter = (liquid, name, filter) => {
  liquid.registerFilter(name, asLiquidFilter(filter));
};

/** @param {import("#engine/template-config.js").RuntimeConfig} config */
export function createLiquid(config) {
  const { includes, input } = config.directories;
  const liquid = new Liquid({
    root: [includes, input],
    extname: ".liquid",
    strictFilters: true,
    jsTruthy: true,
    cache: config.liquidCache,
  });
  // Feed entries render with the post's data, not the surrounding feed's.
  liquid.registerFilter("renderFile", (file, data) =>
    liquid.renderFile(file, data),
  );
  liquid.registerFilter("renderContent", (content, language) => {
    if (language !== "md")
      throw new Error(`Unsupported renderContent language: ${language}`);
    return renderMarkdown(content);
  });
  for (const [name, filter] of Object.entries(config.liquidFilters)) {
    registerTypedFilter(liquid, name, filter);
  }
  for (const [name, fn] of Object.entries(config.liquidShortcodes)) {
    liquid.registerTag(name, createShortcodeTag(fn));
  }
  return liquid;
}
