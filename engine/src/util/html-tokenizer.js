import { Parser } from "htmlparser2";

/**
 * @typedef {[name: string, value: string, isQuoted: boolean]} HtmlAttribute
 * @typedef {{ type: "Chars", chars: string }} CharsToken
 * @typedef {{ type: "Comment", chars: string }} CommentToken
 * @typedef {{ type: "StartTag", tagName: string, attributes: HtmlAttribute[], selfClosing: boolean }} StartTagToken
 * @typedef {{ type: "EndTag", tagName: string }} EndTagToken
 * @typedef {{ type: "Doctype", name: string }} DoctypeToken
 * @typedef {CharsToken | CommentToken | StartTagToken | EndTagToken | DoctypeToken} HtmlToken
 */

/** @type {() => HtmlToken[]} */
const emptyTokens = () => [];
/** @type {() => StartTagToken | undefined} */
const noCurrentTag = () => undefined;

/**
 * Tokenize HTML into StartTag, EndTag, Chars, Comment, and Doctype tokens
 * using htmlparser2 with entities, tag case, and attribute case preserved.
 * @param {string} html
 * @returns {HtmlToken[]}
 */
export function tokenizeHtml(html) {
  let tokens = emptyTokens();
  let currentTag = noCurrentTag();

  const parser = new Parser(
    {
      onprocessinginstruction(name, data) {
        if (name.toLowerCase() === "!doctype") {
          tokens = [
            ...tokens,
            { type: "Doctype", name: data.slice(name.length).trim() },
          ];
        }
      },
      oncomment(chars) {
        tokens = [...tokens, { type: "Comment", chars }];
      },
      ontext(chars) {
        tokens = [...tokens, { type: "Chars", chars }];
      },
      onopentagname(tagName) {
        currentTag = {
          type: "StartTag",
          tagName,
          attributes: [],
          selfClosing: false,
        };
      },
      onattribute(name, value, quote) {
        if (currentTag) {
          currentTag.attributes = [
            ...currentTag.attributes,
            [name, value, Boolean(quote)],
          ];
        }
      },
      onopentag() {
        if (!currentTag) return;
        currentTag.selfClosing = html[parser.endIndex - 1] === "/";
        tokens = [...tokens, currentTag];
        currentTag = undefined;
      },
      onclosetag(tagName, isImplied) {
        if (!isImplied) tokens = [...tokens, { type: "EndTag", tagName }];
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
  return tokens;
}
