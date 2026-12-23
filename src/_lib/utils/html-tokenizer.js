/**
 * HTML tokenizer utilities.
 *
 * Provides functions for tokenizing HTML and generating HTML from tokens.
 * Uses #engine/Util/HtmlTokenizer.js (powered by htmlparser2) for parsing.
 *
 * @typedef {import('#lib/types').HtmlAttribute} HtmlAttribute
 * @typedef {import('#lib/types').HtmlToken} HtmlToken
 * @typedef {import('#lib/types').TokenTransformFn} TokenTransformFn
 */
import { tokenizeHtml } from "#engine/Util/HtmlTokenizer.js";

/**
 * Token type to HTML string converters.
 * @type {Record<string, (token: any) => string>}
 */
const TOKEN_CONVERTERS = {
  Chars: (t) => t.chars,
  Comment: (t) => `<!--${t.chars}-->`,
  StartTag: (t) => {
    /** @param {[string, string, boolean]} attr */
    const serializeAttr = ([name, value, isQuoted]) =>
      !value ? name : isQuoted ? `${name}="${value}"` : `${name}=${value}`;
    const attrs = t.attributes.map(serializeAttr).join(" ");
    const attrStr = attrs ? ` ${attrs}` : "";
    return t.selfClosing
      ? `<${t.tagName}${attrStr} />`
      : `<${t.tagName}${attrStr}>`;
  },
  EndTag: (t) => `</${t.tagName}>`,
  Doctype: (t) => `<!DOCTYPE ${t.name}>`,
};

/**
 * Tokenize HTML, transform each token, and regenerate HTML.
 * @param {string} html - Input HTML string
 * @param {TokenTransformFn} transformFn - Function to transform each token
 * @returns {string} Transformed HTML string
 * @throws {Error} If an unknown token type is encountered
 */
const transformHtml = (html, transformFn) =>
  tokenizeHtml(html)
    .map(transformFn)
    .map((token) => {
      const converter = TOKEN_CONVERTERS[token.type];
      if (!converter) {
        throw new Error(`Unknown token type: ${token.type}`);
      }
      return converter(token);
    })
    .join("");

export { transformHtml };
