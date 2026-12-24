/** @type {Record<string, string>} */
const ATTR_ESCAPES = { "&": "&amp;", '"': "&quot;", "\u00A0": "&nbsp;" };
/** @param {string} value */
const escapeAttribute = (value) =>
  String(value).replace(/[&"\u00A0]/g, (ch) => ATTR_ESCAPES[ch]);

/**
 * @param {string} name
 * @param {Record<string, unknown>} attributes
 */
const tag = (name, attributes) => {
  const attrs = Object.entries(attributes)
    .map(
      ([key, value]) =>
        ` ${key}="${escapeAttribute(String(value == null ? "" : value))}"`,
    )
    .join("");
  return `<${name}${attrs}>`;
};

// Only a width-descriptor srcset needs sizes. A single URL implies 1x.
/**
 * @param {import("../types/index.d.ts").ImageVariant[]} variants
 * @param {string | undefined} sizes
 */
const candidates = (variants, sizes) =>
  variants.length === 1
    ? { srcset: variants[0].url }
    : { srcset: variants.map((entry) => entry.srcset).join(", "), sizes };

/**
 * @param {import("../types/index.d.ts").ImageVariant[]} fallback
 * @param {string | undefined} sizeAttr
 * @param {boolean} responsive
 * @param {Record<string, unknown>} img
 */
function buildImgTag(fallback, sizeAttr, responsive, img) {
  const last = fallback[fallback.length - 1];
  const sizing =
    fallback.length > 1
      ? candidates(fallback, sizeAttr || "auto")
      : responsive && img.loading === "lazy"
        ? // An auto-sized source needs its lazy fallback to opt in, even without a srcset.
          { sizes: "auto" }
        : {};
  return tag("img", {
    ...img,
    src: fallback[0].url,
    width: last.width,
    height: last.height,
    ...sizing,
  });
}

/**
 * @param {import("../types/index.d.ts").ImageVariant[][]} formats
 * @param {import("../types/index.d.ts").ImageVariant[]} fallback
 * @param {string | undefined} sizeAttr
 * @param {string} image
 * @param {{ pictureAttributes?: Record<string, string>, whitespaceMode?: "inline" | "block" }} options
 */
function formatPictureTag(formats, fallback, sizeAttr, image, options) {
  if (formats.length === 1) return image;
  const sources = formats
    .filter((entries) => entries !== fallback)
    .map((entries) =>
      tag("source", {
        type: entries[0].sourceType,
        ...candidates(entries, sizeAttr || "auto"),
      }),
    );
  const picture = tag(
    "picture",
    options.pictureAttributes === undefined ? {} : options.pictureAttributes,
  );
  const children = [...sources, image];
  return options.whitespaceMode === "block"
    ? `${picture}\n  ${children.join("\n  ")}\n</picture>`
    : `${picture}${children.join("")}</picture>`;
}

/** @param {Record<string, unknown>} attributes */
const omitSizes = (attributes) =>
  Object.fromEntries(
    Object.entries(attributes).filter(([key]) => key !== "sizes"),
  );

/**
 * @param {import("../types/index.d.ts").ImageMetadata} metadata
 * @param {Record<string, unknown>} [attributes]
 * @param {{ pictureAttributes?: Record<string, string>, whitespaceMode?: "inline" | "block" }} [options]
 */
export function generateHTML(metadata, attributes = {}, options = {}) {
  const img = omitSizes(attributes);
  if (img.alt === undefined) {
    throw new Error(`Missing \`alt\` attribute on image: ${img.src}`);
  }
  const formats = Object.values(metadata).filter((entries) => entries.length);
  if (!formats.length) {
    throw new Error("No image results found in generateHTML.");
  }
  const fallback = metadata.jpeg?.length ? metadata.jpeg : metadata.webp;
  if (!fallback?.length) {
    throw new Error(
      `Could not find the lowest <img> source for responsive markup for ${img.src}`,
    );
  }
  const responsive = formats.some((entries) => entries.length > 1);
  if (responsive && !attributes.sizes && img.loading !== "lazy") {
    throw new Error(
      `Missing \`sizes\` attribute on image optimization from: ${img.src}`,
    );
  }
  const sizeAttr =
    typeof attributes.sizes === "string" ? attributes.sizes : undefined;
  const image = buildImgTag(fallback, sizeAttr, responsive, img);
  return formatPictureTag(formats, fallback, sizeAttr, image, options);
}
