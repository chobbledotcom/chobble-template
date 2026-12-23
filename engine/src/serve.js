import { posix as path } from "node:path";

/**
 * @typedef {import("#engine/template-config.js").RuntimeConfig} RuntimeConfig
 * @typedef {RuntimeConfig["stylesheet"]} RuntimeStylesheet
 */

/**
 * @param {string[]} files
 * @param {RuntimeConfig["directories"]} directories
 * @param {RuntimeStylesheet} stylesheet
 */
function isCssOnly(files, directories, stylesheet) {
  let sass = false;
  for (const file of files) {
    if (stylesheet?.cssOnly?.(file)) sass = true;
    else if (!file.endsWith(".css") || file.startsWith(directories.includes)) {
      return null;
    }
  }
  return sass;
}

/**
 * @param {string} prefix
 * @param {Pick<RuntimeConfig, "directories" | "stylesheet">} config
 * @param {string[]} files
 * @param {Map<string, string>} copies
 * @returns {Parameters<import("#dev-server/server.js").default["broadcast"]>[0]}
 */
export function reloadEvent(
  prefix,
  { directories, stylesheet },
  files,
  copies,
) {
  const sass = isCssOnly(files, directories, stylesheet);
  if (sass === null) return { type: "eleventy.reload" };

  const stylesheets =
    sass && stylesheet && typeof stylesheet.url === "string"
      ? [path.join(prefix, stylesheet.url)]
      : [];
  for (const [destination, source] of copies) {
    if (files.includes(source)) {
      stylesheets.push(
        path.join(prefix, path.relative(directories.output, destination)),
      );
    }
  }
  return { type: "eleventy.reload", subtype: "css", build: { stylesheets } };
}
