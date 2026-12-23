/**
 * Re-export canonical HTML token types from #engine/util/html-tokenizer.js
 * so parser and wrapper utilities stay in sync.
 */
export type {
  HtmlAttribute,
  CharsToken,
  CommentToken,
  StartTagToken,
  EndTagToken,
  DoctypeToken,
  HtmlToken,
} from "#engine/util/html-tokenizer.js";

import type { HtmlToken } from "#engine/util/html-tokenizer.js";

/**
 * Token type discriminator values
 */
export type HtmlTokenType = HtmlToken["type"];

/**
 * Function that transforms a token, returning a modified (or same) token
 */
export type TokenTransformFn = (token: HtmlToken) => HtmlToken;
