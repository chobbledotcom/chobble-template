import MarkdownIt from "markdown-it";

// Indented HTML from Liquid includes is markup, not a code block. Authors
// can still use fences for intentional code samples.
const markdown = new MarkdownIt({ html: true }).disable("code");

/** @param {import("markdown-it").MarkdownToken} token */
function stripPlusPlus(token) {
  if (!token.children) return;
  for (const child of token.children) {
    if (child.type === "text") {
      child.content = child.content.replaceAll("++", "");
    }
  }
}

markdown.core.ruler.after("inline", "strip_plus_plus", ({ tokens }) => {
  for (const token of tokens) stripPlusPlus(token);
});

// A hard-wrapped prose line can start with a dash. Require a blank line
// before a top-level list without changing nested lists or sibling items.
const { ruler } = markdown.block;
const { fn: listRule, alt } = ruler.__rules__[ruler.__find__("list")];
ruler.at(
  "list",
  (state, startLine, endLine, silent) => {
    if (silent && state.parentType === "paragraph" && state.listIndent < 0)
      return false;
    return listRule(state, startLine, endLine, silent);
  },
  { alt },
);

/** @param {string} source */
export function renderMarkdown(source) {
  return markdown.render(source);
}
