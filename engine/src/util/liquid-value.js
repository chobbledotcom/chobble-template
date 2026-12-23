import { isPlainObject } from "#engine/data/merge.js";

/** @param {string} text */
export const hasLiquid = (text) => text.includes("{{") || text.includes("{%");

/**
 * Recursively transform string leaves inside arrays and plain objects.
 * @param {unknown} value
 * @param {(text: string) => unknown} renderString
 * @returns {Promise<unknown>}
 */
export async function mapLiquidValue(value, renderString) {
  if (typeof value === "string") return renderString(value);
  if (Array.isArray(value)) {
    return Promise.all(value.map((item) => mapLiquidValue(item, renderString)));
  }
  if (isPlainObject(value)) {
    const entries = await Promise.all(
      Object.entries(value).map(async ([key, item]) => [
        key,
        await mapLiquidValue(item, renderString),
      ]),
    );
    return Object.fromEntries(entries);
  }
  return value;
}

/**
 * Read comma-tolerant positional shortcode arguments from a Liquid tokenizer.
 * @template T
 * @param {{ end(): boolean, skipBlank(): void, peek(): string, advance(): void }} tokenizer
 * @param {() => T} readToken
 * @returns {T[]}
 */
export function readPositionalArgs(tokenizer, readToken) {
  /** @type {T[]} */
  const args = [];
  while (!tokenizer.end()) {
    const token = readToken();
    if (!token) break;
    args.push(token);
    tokenizer.skipBlank();
    if (tokenizer.peek() === ",") tokenizer.advance();
  }
  return args;
}
