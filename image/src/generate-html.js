const ATTR_ESCAPES = { "&": "&amp;", '"': "&quot;", "\u00A0": "&nbsp;" };
const escapeAttribute = (value) =>
  String(value).replace(/[&"\u00A0]/g, (ch) => ATTR_ESCAPES[ch]);

const tag = (name, attributes) => {
  const attrs = Object.entries(attributes)
    .map(([key, value]) => ` ${key}="${escapeAttribute(String(value ?? ""))}"`)
    .join("");
  return `<${name}${attrs}>`;
};

// Only a width-descriptor srcset needs sizes. A single URL implies 1x.
const candidates = (variants, sizes) => variants.length === 1
  ? { srcset: variants[0].url }
  : { srcset: variants.map(entry => entry.srcset).join(", "), sizes };

/**
 * @param {import("../types/index.d.ts").ImageMetadata} metadata
 * @param {Record<string, any>} [attributes]
 * @param {{ pictureAttributes?: Record<string, string>, whitespaceMode?: "inline" | "block" }} [options]
 */
export function generateHTML(metadata, attributes = {}, options = {}) {
  const { sizes, ...img } = attributes;
  if (img.alt === undefined) {
    throw new Error(`Missing \`alt\` attribute on image: ${img.src}`);
  }

  const formats = Object.values(metadata).filter(entries => entries.length);
  if (!formats.length) throw new Error("No image results found in generateHTML.");
  const fallback = metadata.jpeg?.length ? metadata.jpeg : metadata.webp;
  if (!fallback?.length) {
    throw new Error(`Could not find the lowest <img> source for responsive markup for ${img.src}`);
  }

  const lazy = img.loading === "lazy";
  const responsive = formats.some(entries => entries.length > 1);
  if (responsive && !sizes && !lazy) {
    throw new Error(`Missing \`sizes\` attribute on image optimization from: ${img.src}`);
  }

  const { width, height } = fallback.at(-1);
  img.src = fallback[0].url;
  img.width = width;
  img.height = height;
  if (fallback.length > 1) {
    Object.assign(img, candidates(fallback, sizes || "auto"));
  } else if (responsive && lazy) {
    // An auto-sized source needs its lazy fallback to opt in, even without a srcset.
    img.sizes = "auto";
  }
  const image = tag("img", img);
  if (formats.length === 1) return image;

  const sources = formats.filter(entries => entries !== fallback).map(entries =>
    tag("source", { type: entries[0].sourceType, ...candidates(entries, sizes || "auto") })
  );
  const picture = tag("picture", options.pictureAttributes ?? {});
  const children = [...sources, image];
  return options.whitespaceMode === "block"
    ? `${picture}\n  ${children.join("\n  ")}\n</picture>`
    : `${picture}${children.join("")}</picture>`;
}
