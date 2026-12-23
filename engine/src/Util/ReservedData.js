import { isPlainObject } from "../Data/Merge.js";

const PAGE_FIELDS = new Set([
  "date",
  "inputPath",
  "fileSlug",
  "filePathStem",
  "url",
  "outputPath",
]);

function reservedName(parts) {
  const [root, field] = parts;
  if (root === "content" || root === "collections") return root;
  if (root === "page") {
    if (parts.length === 1) return "page";
    if (PAGE_FIELDS.has(field)) return `page.${field}`;
  }
}

export function checkReservedPath(parts, source) {
  if (parts[0] === "templateEngineOverride") {
    throw new TypeError(
      `Unsupported templateEngineOverride in ${source}; syntax is determined by the file extension.`,
    );
  }
  const name = reservedName(parts);
  if (name) {
    throw new TypeError(
      `Cannot override reserved template data: ${name} (source: ${source}).`,
    );
  }
}

function reservedPageKeys(page) {
  if (!isPlainObject(page)) return ["page"];
  return [...PAGE_FIELDS]
    .filter((key) => key in page)
    .map((key) => `page.${key}`);
}

export function checkReservedData(data, source) {
  if ("templateEngineOverride" in data) {
    throw new TypeError(
      `Unsupported templateEngineOverride in ${source}; syntax is determined by the file extension.`,
    );
  }
  const reserved = [];
  if ("content" in data) reserved.push("content");
  if ("collections" in data) reserved.push("collections");
  if ("page" in data) reserved.push(...reservedPageKeys(data.page));
  if (reserved.length) {
    throw new TypeError(
      `Cannot override reserved template data: ${reserved.join(", ")} (source: ${source}).`,
    );
  }
}
