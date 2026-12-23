/**
 * Re-export canonical HTML token types from #engine/Util/HtmlTokenizer.js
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
} from "#engine/Util/HtmlTokenizer.js";

import type { HtmlToken } from "#engine/Util/HtmlTokenizer.js";

/**
 * Token type discriminator values
 */
export type HtmlTokenType = HtmlToken["type"];

/**
 * Function that transforms a token, returning a modified (or same) token
 */
export type TokenTransformFn = (token: HtmlToken) => HtmlToken;
