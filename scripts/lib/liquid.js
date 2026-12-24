import { execFileSync } from "node:child_process";
import { readdirSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { LiquidError } from "liquidjs";
import { YAMLError } from "yaml";
import { compileGlobs } from "#engine/util/glob-matcher.js";
import { ROOT_DIR } from "#lib/paths.js";
import { liquidContent } from "#scripts/lib/liquid-content.js";
import { flatten } from "#scripts/lib/liquid-expressions.js";
import { siteTargets } from "#scripts/lib/liquid-targets.js";
import { prelude, projectTemplate } from "#scripts/lib/liquid-templates.js";

// openProject can run repeatedly in one editor session. Read the schema graph
// in a fresh module cache so edits to imported field factories take effect.
/** @param {string} configFileName */
export const liquidProject = async (configFileName) => {
  const src = join(configFileName ? dirname(configFileName) : ROOT_DIR, "src");
  const { targets, watchedFiles } = await siteTargets(src);
  const script = join(ROOT_DIR, "scripts/lib/liquid-scope.js");
  const schemas = join(ROOT_DIR, "src/_lib/utils/block-schema");
  return {
    snapshot: execFileSync(process.execPath, [script], { encoding: "utf8" }),
    targets,
    isExcluded: compileGlobs(targets.excluded),
    watchedFiles: [
      ...watchedFiles,
      script,
      `${schemas}.js`,
      ...readdirSync(schemas).map((file) => join(schemas, file)),
    ],
  };
};

/** @typedef {{ shared: string, targets: import("#scripts/lib/liquid-parts.js").Targets, isExcluded: (file: string) => boolean, blocks: Record<string, string>, authored: Record<string, string> }} Scopes */

/**
 * @typedef {Awaited<ReturnType<typeof liquidContent>>} Page
 * @typedef {import("#scripts/lib/liquid-parts.js").Part} Part
 */

/** The engine expects an array at pagination.data. Map that constraint
 * directly to the source, even if no expression reads the alias.
 * @param {Page["pagination"]} pagination @returns {Part} */
const checkPagination = (pagination) => {
  if (!pagination) return "";
  const { start, length } = pagination;
  return [
    "declare const $source: PaginationSource<typeof $front, SourcePath, TagCollections, CustomCollections>;\nconst ",
    { text: "$items", start, length, kind: 1 },
    ": readonly unknown[] = $source;\n",
  ];
};

/** @param {string} file @param {Scopes} scopes @param {Page} page @param {string | undefined} block */
const pageScope = (file, scopes, { data, pagination, computed }, block) => {
  const partial = file.startsWith("_includes/")
    ? `${JSON.stringify(file.slice("_includes/".length))}: true`
    : "";
  return `
    import type { Scope, Includes, PaginationSource, PipeDelimited } from "#lib/types/liquid-scope.js";
    declare global { interface LiquidPartials { ${partial} } }
    type Inputs = Includes<${scopes.shared}, keyof LiquidPartials | ${scopes.targets.RenderFile}>;
    type Embedded = keyof LiquidPartials | ${scopes.targets.embedded};
    const $front = ${JSON.stringify(data)} as const;
    type SourcePath = ${JSON.stringify(pagination ? pagination.source : [])};
    type AliasPath = ${JSON.stringify(pagination ? pagination.alias : [])};
    type Definitions = ${JSON.stringify(computed)};
    type TagCollections = ${scopes.targets.tagCollections};
    type CustomCollections = ${scopes.targets.customCollections};
    type PageScope<Self extends string = never> = Scope<${JSON.stringify(file)}, Inputs, ${block || "never"}, typeof $front, SourcePath, AliasPath, Definitions, Self, TagCollections, CustomCollections>;
    declare const $scope: PageScope;
    declare function $input<Self extends string>(key: Self): PageScope<Self>;
  `;
};

/** @param {string} file @param {Scopes} scopes @param {Page} page @param {string} [block] */
const projectFile = async (file, scopes, page, block) => {
  const { fragments, pagination, checks } = page;
  if (!fragments.length && !pagination)
    return flatten(["export {};\n", checks], scopes.targets);
  const scope = pageScope(file, scopes, page, block);
  const parts = [];
  for (const fragment of fragments) {
    const body = await projectTemplate(
      fragment,
      block,
      file,
      scopes.targets.paths,
    ).catch((error) => {
      if (!LiquidError.is(error)) throw error;
      const { offset, content } = fragment;
      const start = offset(error.token.begin);
      const end = offset(Math.min(error.token.end, content.length));
      return diagnostic(error.message, start, end - start);
    });
    if (typeof body === "object" && "diagnostics" in body) return body;
    parts.push(body);
  }
  return flatten(
    [checks, scope, prelude, checkPagination(pagination), parts],
    scopes.targets,
  );
};

/** @param {string} fileName @param {string} content @param {Scopes} scopes */
export const transformLiquid = async (fileName, content, scopes) => {
  const path = relative(ROOT_DIR, fileName).replaceAll("\\", "/");
  const file = path.slice(path.indexOf("src/") + "src/".length);
  if (scopes.isExcluded(`${scopes.targets.inputPrefix}${file}`))
    return flatten("export {};", scopes.targets);
  if (file.startsWith("_includes/")) {
    const name = file.slice("_includes/".length);
    const block = scopes.blocks[name];
    if (!block && name.startsWith("design-system/blocks/")) {
      return diagnostic(`No block schema for ${name}`, 0, 0);
    }
    const fragments = [{ content, block: false, offset: Number }];
    return projectFile(
      file,
      scopes,
      { data: {}, computed: [], fragments, pagination: undefined, checks: [] },
      block,
    );
  }
  const page = await liquidContent(file, content, scopes.authored).catch(
    (error) => {
      const [start, end] = error instanceof YAMLError ? error.pos : [0, 0];
      return diagnostic(
        error.message,
        start,
        Math.min(content.length, end) - start,
      );
    },
  );
  if ("diagnostics" in page) return page;
  return projectFile(file, scopes, page);
};

/** @param {string} messageText @param {number} start @param {number} length */
export const diagnostic = (messageText, start, length) => ({
  extension: ".ts",
  text: "",
  diagnostics: [{ code: 4, messageText, start, length }],
});
