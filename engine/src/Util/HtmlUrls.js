// URL attributes adapted from @11ty/posthtml-urls 1.0.3 (MIT, engine/LICENSE).
import { Parser } from "htmlparser2";
import parseSrcset from "parse-srcset";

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

export function rewriteUrls(html, rewrite) {
  let result = "";
  let cursor = 0;
  let fields, meta;

  // With entity decoding off, endIndex points just past the original value.
  // Splice only changed values: scripts, SVG, entities and whitespace stay intact.
  function replace(value, next, end, quote) {
    if (next === value) return;
    result += html.slice(cursor, end - value.length);
    if (quote === "'") result += next.replaceAll("'", "&#39;");
    else if (quote === '"') result += next.replaceAll('"', "&quot;");
    else result += `"${next.replaceAll('"', "&quot;")}"`;
    cursor = end;
  }

  function recordMetaField(name, value, quote, end) {
    // Either attribute can appear first. Only remember the first of each.
    if (name === "http-equiv" && meta.refresh === undefined) {
      meta.refresh = value.toLowerCase() === "refresh";
    }
    if (name === "content" && meta.content === undefined) {
      meta.content = { value, quote, end };
    }
  }

  function handleMetaAttribute(name, value, quote, end) {
    recordMetaField(name, value, quote, end);
    if (!meta.refresh || !meta.content) return;
    const { content } = meta;
    const next = content.value.replace(
      refresh,
      (_, prefix, delimiter, url, trailing) =>
        prefix + delimiter + rewrite(url) + delimiter + trailing,
    );
    replace(content.value, next, content.end, content.quote);
    meta = undefined;
  }

  const parser = new Parser(
    {
      onopentagname(name) {
        fields = Object.hasOwn(attributes, name) ? attributes[name] : undefined;
        meta = name === "meta" ? {} : undefined;
      },
      onattribute(name, value, quote) {
        if (meta) {
          handleMetaAttribute(name, value, quote, parser.endIndex);
        } else if (value && fields?.includes(name)) {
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
