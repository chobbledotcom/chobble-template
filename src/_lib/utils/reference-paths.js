import { posix } from "node:path";
import { normalizeSeparators } from "#engine/util/path-normalizer.js";

/** Remote URL prefixes accepted by frontmatter thumbnail resolution. */
export const EXTERNAL_URL_PREFIXES = Object.freeze(["https://", "http://"]);

/** Remote URL prefixes accepted by image URL/shortcode resolution. */
export const REMOTE_IMAGE_PREFIXES = Object.freeze([
  ...EXTERNAL_URL_PREFIXES,
  "//",
  "data:",
]);

/** @param {string} url */
export const isRemoteImageUrl = (url) =>
  REMOTE_IMAGE_PREFIXES.some((prefix) => url.startsWith(prefix));

/** Canonical snippet stem (basename without trailing `.md`). Preserves dots in
 * names like `promo.v2` and strips directory prefixes to prevent traversal.
 * @param {string} name */
const snippetStem = (name) => posix.basename(normalizeSeparators(name), ".md");

/** Canonical snippet filename inside `src/snippets/`.
 * @param {string} name */
export const snippetFilename = (name) => `${snippetStem(name)}.md`;

/** Accepted static reference forms for a snippet relative to `src/snippets/`.
 * @param {string} relativeFile */
export const snippetReferenceForms = (relativeFile) => [
  snippetStem(relativeFile),
  snippetFilename(relativeFile),
  `src/snippets/${relativeFile}`,
  `snippets/${relativeFile}`,
];

/** Reduce an accepted image reference to a `src/`-relative path.
 * @param {string} imageName */
export const imageSrcRelative = (imageName) => {
  if (imageName.startsWith("/")) return imageName.slice(1);
  if (imageName.startsWith("src/")) return imageName.slice(4);
  if (imageName.startsWith("images/")) return imageName;
  return `images/${imageName}`;
};

/** Accepted static reference forms for a `src/`-relative image file.
 * @param {string} file */
export const imageReferenceForms = (file) => [
  `/${file}`,
  `src/${file}`,
  ...(file.startsWith("images/") ? [file, file.slice("images/".length)] : []),
];

/** Reduce a thumbnail reference to a `src/`-relative path.
 * @param {string} imagePath */
export const thumbnailSrcRelative = (imagePath) =>
  imagePath.replace(/^\//, "").replace(/^src\//, "");

/** Accepted static reference forms for a `src/`-relative thumbnail image.
 * @param {string} file */
export const thumbnailReferenceForms = (file) => [
  `/${file}`,
  `src/${file}`,
  file,
  `/src/${file}`,
];

/** Reduce a download reference to a `src/`-relative path.
 * @param {string} urlPath */
export const downloadSrcRelative = (urlPath) =>
  String(urlPath).replace(/^\.?\//, "");

/** Accepted static reference forms for a `src/`-relative downloadable file.
 * @param {string} file */
export const downloadReferenceForms = (file) => [file, `./${file}`, `/${file}`];
