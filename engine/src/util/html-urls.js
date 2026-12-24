// URL attributes adapted from @11ty/posthtml-urls 1.0.3 (MIT, engine/LICENSE).
import { Parser } from "htmlparser2";
import parseSrcset from "parse-srcset";

/** @type {Record<string, string[]>} */
const attributes = {
  a: ["href", "ping"],
  area: ["href", "ping"],
  audio: ["src"],
  base: ["href"],
  blockquote: ["cite"],
  button: ["formaction"],
  del: ["cite"],
  embed: ["src"],
  form: ["action"],
  iframe: ["src"],
  img: ["src", "srcset"],
  input: ["formaction", "src"],
  ins: ["cite"],
  link: ["href", "imagesrcset"],
  object: ["data"],
  q: ["cite"],
  script: ["src"],
  source: ["src", "srcset"],
  track: ["src"],
  video: ["poster", "src"],
};

/**
 * @param {string} name
 * @param {string} value
 * @param {(url: string) => string} rewrite
 */
function rewriteAttribute(name, value, rewrite) {
  if (name === "ping") return value.replace(/\S+/g, (url) => rewrite(url));
  if (name !== "srcset" && name !== "imagesrcset") return rewrite(value.trim());

  // Commas inside a candidate (notably a data URI) are not separators.
  const candidates = parseSrcset(value);
  if (!candidates.length) return value;
  return candidates
    .map(({ url, w, h, d }) => {
      const width = w === undefined ? "" : ` ${w}w`;
      const height = h === undefined ? "" : ` ${h}h`;
      const density = d === undefined ? "" : ` ${d}x`;
      return rewrite(url) + width + height + density;
    })
    .join(", ");
}

// Adapted from http-equiv-refresh 2.0.1. Leave timed reloads without URLs alone.
const refresh = /^(\s*\d+\s*;\s*(?:url\s*=\s*)?)(["']?)(.+?)\2(\s*)$/i;

/**
 * @typedef {{ refresh?: boolean, content?: { value: string, quote: string | null | undefined, end: number } }} MetaState
 */

/** @type {() => { fields: string[] | undefined, meta: MetaState | undefined }} */
const createHtmlUrlState = () => ({ fields: undefined, meta: undefined });

/**
 * @param {string} html
 * @param {(url: string) => string} rewrite
 */
export function rewriteUrls(html, rewrite) {
  let result = "";
  let cursor = 0;
  const state = createHtmlUrlState();

  // With entity decoding off, endIndex points just past the original value.
  // Splice only changed values: scripts, SVG, entities and whitespace stay intact.
  /**
   * @param {string} value
   * @param {string} next
   * @param {number} end
   * @param {string | null | undefined} quote
   */
  function replace(value, next, end, quote) {
    if (next === value) return;
    result += html.slice(cursor, end - value.length);
    if (quote === "'") result += next.replaceAll("'", "&#39;");
    else if (quote === '"') result += next.replaceAll('"', "&quot;");
    else result += `"${next.replaceAll('"', "&quot;")}"`;
    cursor = end;
  }

  /**
   * @param {{ refresh?: boolean, content?: { value: string, quote: string | null | undefined, end: number } }} current
   * @param {string} name
   * @param {string} value
   * @param {string | null | undefined} quote
   * @param {number} end
   */
  function recordMetaField(current, name, value, quote, end) {
    // Either attribute can appear first. Only remember the first of each.
    if (name === "http-equiv" && current.refresh === undefined) {
      current.refresh = value.toLowerCase() === "refresh";
    }
    if (name === "content" && current.content === undefined) {
      current.content = { value, quote, end };
    }
  }

  /**
   * @param {{ refresh?: boolean, content?: { value: string, quote: string | null | undefined, end: number } }} current
   * @param {string} name
   * @param {string} value
   * @param {string | null | undefined} quote
   * @param {number} end
   */
  function handleMetaAttribute(current, name, value, quote, end) {
    recordMetaField(current, name, value, quote, end);
    if (!current.refresh || !current.content) return;
    const next = current.content.value.replace(
      refresh,
      (_, prefix, delimiter, url, trailing) =>
        prefix + delimiter + rewrite(url) + delimiter + trailing,
    );
    replace(
      current.content.value,
      next,
      current.content.end,
      current.content.quote,
    );
    state.meta = undefined;
  }

  const parser = new Parser(
    {
      onopentagname(name) {
        state.fields = Object.hasOwn(attributes, name)
          ? attributes[name]
          : undefined;
        state.meta = name === "meta" ? {} : undefined;
      },
      onattribute(name, value, quote) {
        if (state.meta) {
          handleMetaAttribute(state.meta, name, value, quote, parser.endIndex);
        } else if (value && state.fields?.includes(name)) {
          replace(
            value,
            rewriteAttribute(name, value, rewrite),
            parser.endIndex,
            quote,
          );
        }
      },
    },
    { decodeEntities: false },
  );
  parser.end(html);
  return cursor ? result + html.slice(cursor) : html;
}
