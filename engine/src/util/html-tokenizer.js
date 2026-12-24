import { Parser } from "htmlparser2";

/**
 * @typedef {[name: string, value: string, isQuoted: boolean]} HtmlAttribute
 * @typedef {{ type: "Chars", chars: string }} CharsToken
 * @typedef {{ type: "Comment", chars: string }} CommentToken
 * @typedef {{ type: "StartTag", tagName: string, attributes: HtmlAttribute[], selfClosing: boolean }} StartTagToken
 * @typedef {{ type: "EndTag", tagName: string }} EndTagToken
 * @typedef {{ type: "Doctype", name: string }} DoctypeToken
 * @typedef {CharsToken | CommentToken | StartTagToken | EndTagToken | DoctypeToken} HtmlToken
 * @typedef {{ tagName: string, attributes: Set<HtmlAttribute> }} PendingTag
 */

/** @type {() => Set<HtmlToken>} */
const emptyTokens = () => new Set();
/** @type {() => PendingTag | undefined} */
const noCurrentTag = () => undefined;

/**
 * Tokenize HTML into StartTag, EndTag, Chars, Comment, and Doctype tokens
 * using htmlparser2 with entities, tag case, and attribute case preserved.
 * @param {string} html
 * @returns {HtmlToken[]}
 */
export function tokenizeHtml(html) {
  const tokens = emptyTokens();
  let currentTag = noCurrentTag();

  const parser = new Parser(
    {
      onprocessinginstruction(name, data) {
        if (name.toLowerCase() === "!doctype") {
          tokens.add({
            type: "Doctype",
            name: data.slice(name.length).trim(),
          });
        }
      },
      oncomment(chars) {
        tokens.add({ type: "Comment", chars });
      },
      ontext(chars) {
        tokens.add({ type: "Chars", chars });
      },
      onopentagname(tagName) {
        currentTag = { tagName, attributes: new Set() };
      },
      onattribute(name, value, quote) {
        currentTag?.attributes.add([name, value, Boolean(quote)]);
      },
      onopentag() {
        if (!currentTag) return;
        tokens.add({
          type: "StartTag",
          tagName: currentTag.tagName,
          attributes: Array.from(currentTag.attributes),
          selfClosing: html[parser.endIndex - 1] === "/",
        });
        currentTag = undefined;
      },
      onclosetag(tagName, isImplied) {
        if (!isImplied) tokens.add({ type: "EndTag", tagName });
      },
    },
    {
      decodeEntities: false,
      lowerCaseTags: false,
      lowerCaseAttributeNames: false,
      recognizeSelfClosing: true,
    },
  );
  parser.end(html);
  return Array.from(tokens);
}
