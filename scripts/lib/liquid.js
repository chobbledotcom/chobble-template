import { execFileSync } from "node:child_process";
import { readdirSync } from "node:fs";
import { join } from "node:path";
import { parseFrontMatter } from "@chobble/engine/front-matter";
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

/** @typedef {{ inputs: string, blocks: Record<string, string> }} Scopes */

/** Includes are parsed as Liquid directly. Pages and layouts have front matter;
 * pad its source range so all subsequent offsets still refer to the input.
 * @param {string} source @param {string} file @param {Scopes} scopes */
const projectFile = async (source, file, scopes) => {
  const partial = file.startsWith("_includes/");
  const name = partial ? file.slice("_includes/".length) : file;
  const block = partial && scopes.blocks[name];
  if (!block && name.startsWith("design-system/blocks/")) {
    return diagnostic(`No block schema for ${name}`, 0, 0);
  }
  const { data, content } = partial
    ? { data: {}, content: source }
    : parseFrontMatter(source);
  // watchedFiles can't discover new files. Let TypeScript merge the paths of
  // the partials currently in the project, even when a caller hasn't changed.
  const key = JSON.stringify(name);
  const scope = `
    import type { Scope, Includes, PipeDelimited } from "#lib/types/liquid-scope.js";
    declare global { interface LiquidPartials { ${partial ? `${key}: true` : ""} } }
    type Inputs = ${scopes.inputs};
    const $front = ${JSON.stringify(data)};
    declare const $scope: Scope<${key}, Inputs, ${block || "never"}, typeof $front>;
  `;
  return projectTemplate(
    content.padStart(source.length),
    scope,
    Boolean(block),
  );
};

/** @param {string} fileName @param {string} content @param {Scopes} scopes */
export const transformLiquid = (fileName, content, scopes) => {
  const path = fileName.replaceAll("\\", "/");
  const file = path.slice(path.lastIndexOf("/src/") + "/src/".length);
  return projectFile(content, file, scopes).catch((error) => {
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
