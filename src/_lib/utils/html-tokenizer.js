/**
 * HTML tokenizer utilities.
 *
 * Provides functions for tokenizing HTML and generating HTML from tokens.
 * Uses #engine/util/html-tokenizer.js (powered by htmlparser2) for parsing.
 *
 * @typedef {import('#lib/types').HtmlAttribute} HtmlAttribute
 * @typedef {import('#lib/types').HtmlToken} HtmlToken
 * @typedef {import('#lib/types').TokenTransformFn} TokenTransformFn
 */
import { tokenizeHtml } from "#engine/util/html-tokenizer.js";

/**
 * Tokenize HTML, transform each token, and regenerate HTML.
 * @param {string} html - Input HTML string
 * @param {TokenTransformFn} transformFn - Function to transform each token
 * @returns {string} Transformed HTML string
 */
const transformHtml = (html, transformFn) => {
  /** @param {HtmlAttribute} attr */
  const serializeAttr = ([name, value, isQuoted]) =>
    !value ? name : isQuoted ? `${name}="${value}"` : `${name}=${value}`;

  /**
   * @param {{ type: string }} token
   * @returns {never}
   */
  const throwUnknownToken = (token) => {
    throw new Error(`Unknown token type: ${token.type}`);
  };

  /**
   * @param {import("#lib/types").StartTagToken} token
   * @returns {string}
   */
  const serializeStartTag = (token) => {
    const attrs = token.attributes.map(serializeAttr).join(" ");
    const attrStr = attrs ? ` ${attrs}` : "";
    return token.selfClosing
      ? `<${token.tagName}${attrStr} />`
      : `<${token.tagName}${attrStr}>`;
  };

  /**
   * Serialize a single HTML token back to HTML source.
   * @param {HtmlToken} token
   * @returns {string}
   */
  const serializeToken = (token) => {
    switch (token.type) {
      case "Chars":
        return token.chars;
      case "Comment":
        return `<!--${token.chars}-->`;
      case "StartTag":
        return serializeStartTag(token);
      case "EndTag":
        return `</${token.tagName}>`;
      case "Doctype":
        return `<!DOCTYPE ${token.name}>`;
      default:
        return throwUnknownToken(token);
    }
  };

  return tokenizeHtml(html).map(transformFn).map(serializeToken).join("");
};

export { transformHtml };
