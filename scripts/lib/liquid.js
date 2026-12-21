import { execFileSync } from "node:child_process";
import { readdirSync } from "node:fs";
import { join } from "node:path";
import { LiquidError } from "liquidjs";
import { ROOT_DIR } from "#lib/paths.js";
import { projectTemplate } from "#scripts/lib/liquid-templates.js";

// openProject can run repeatedly in one editor session. Read the schema graph
// in a fresh module cache so edits to imported field factories take effect.
export const liquidProject = () => {
  const script = join(ROOT_DIR, "scripts/lib/liquid-scope.js");
  const schemas = join(ROOT_DIR, "src/_lib/utils/block-schema");
  return {
    snapshot: execFileSync(process.execPath, [script], { encoding: "utf8" }),
    watchedFiles: [
      script,
      `${schemas}.js`,
      ...readdirSync(schemas).map((file) => join(schemas, file)),
    ],
  };
};

/** @param {string} fileName @param {string} content @param {Record<string, string>} scopes */
export const transformLiquid = (fileName, content, scopes) => {
  const path = fileName.replaceAll("\\", "/");
  const template = path.slice(path.lastIndexOf("/design-system/") + 1);
  const scope = scopes[template];
  if (!scope) return diagnostic(`No block schema for ${template}`, 0, 0);
  return projectTemplate(content, scope).catch((error) => {
    if (!LiquidError.is(error)) throw error;
    const { begin, end } = error.token;
    return diagnostic(
      error.message,
      begin,
      Math.min(content.length, end) - begin,
    );
  });
};

/** @param {string} messageText @param {number} start @param {number} length */
const diagnostic = (messageText, start, length) => ({
  extension: ".ts",
  text: "",
  diagnostics: [{ code: 4, messageText, start, length }],
});
