import { existsSync, readFileSync, statSync } from "node:fs";
import nodePath, { posix as path } from "node:path";
import picomatch from "picomatch";
import { isDynamicPattern } from "tinyglobby";
import { isTemplate } from "#engine/template-file-slug.js";
import { compileGlobs, findFiles } from "#engine/util/glob-matcher.js";
import {
  dirContains,
  fileKey,
  normalizeSeparators,
  stripDotSlash,
  toDir,
} from "#engine/util/path-normalizer.js";

/** @param {string} source @param {string} [projectRoot] */
export function passthroughRule(source, projectRoot = ".") {
  const raw = nodePath.isAbsolute(source)
    ? nodePath.relative(projectRoot, source)
    : source;
  const input = path.normalize(normalizeSeparators(raw));
  const dynamic = isDynamicPattern(input);
  const directory =
    !dynamic &&
    Boolean(
      statSync(nodePath.resolve(projectRoot, input), {
        throwIfNoEntry: false,
      })?.isDirectory(),
    );
  const glob = directory ? path.join(input, "**") : input;
  const root = fileKey((dynamic ? picomatch.scan(input).base : input) || ".");
  return { input, dynamic, directory, glob, root };
}

/** @param {string} raw @param {string} baseDir @param {boolean} unanchoredAnywhere */
function parseIgnoreLine(raw, baseDir, unanchoredAnywhere) {
  const line = raw.trim();
  // Ignore files are exclusion-only; negation has never been supported.
  if (!line || line.startsWith("#") || line.startsWith("!")) return;
  // In .gitignore a trailing slash restricts the kind, not the depth.
  // A leading or interior slash anchors the pattern to the ignore file.
  const directory = line.endsWith("/");
  const name = directory ? line.slice(0, -1) : line;
  const anywhere = unanchoredAnywhere && !name.includes("/");
  return path.join(baseDir, anywhere ? "**" : "", name, directory ? "**" : "");
}

/** @param {string} file @param {Set<string>} patterns @param {{ baseDir?: string, unanchoredAnywhere?: boolean }} [options] */
export function readIgnoreFile(
  file,
  patterns,
  { baseDir = ".", unanchoredAnywhere = false } = {},
) {
  if (!existsSync(file)) return;
  for (const raw of readFileSync(file, "utf8").split("\n")) {
    const pattern = parseIgnoreLine(raw, baseDir, unanchoredAnywhere);
    if (pattern) patterns.add(pattern);
  }
}

/** @param {{ projectRoot?: string, input: string, output?: string }} options */
export function collectIgnoreRules({ projectRoot = ".", input, output }) {
  const ignoreFiles = new Set([
    "./.eleventyignore",
    `${input}.eleventyignore`,
    "./.gitignore",
  ]);
  const ignored = new Set(["**/node_modules/**", ".git/**"]);
  for (const rel of ignoreFiles) {
    readIgnoreFile(nodePath.resolve(projectRoot, rel), ignored, {
      baseDir: path.dirname(rel),
      unanchoredAnywhere: rel === "./.gitignore",
    });
  }
  if (output && !dirContains(output, input)) ignored.add(`${output}**`);
  return { ignoreFiles, ignored };
}

/** @param {{ input: string, includes?: string, layouts?: string, data?: string }} dirs */
export function dependencyPatterns({ input, includes, layouts, data }) {
  const dependencies = new Set();
  for (const dir of [includes, layouts, data]) {
    if (dir && dir !== input) dependencies.add(`${dir}**`);
  }
  return dependencies;
}

/** @param {{ projectRoot?: string, input: string, output?: string, includes?: string, layouts?: string, data?: string }} options */
export function collectDiscoveryRules({
  projectRoot = ".",
  input,
  output,
  includes,
  layouts,
  data,
}) {
  return {
    ...collectIgnoreRules({ projectRoot, input, output }),
    dependencies: dependencyPatterns({ input, includes, layouts, data }),
  };
}

/** @param {string} projectRoot @param {string} input @param {string | undefined} value @param {boolean} resolved @param {string} fallback */
const resolveDir = (projectRoot, input, value, resolved, fallback) => {
  const target = value ?? fallback;
  if (nodePath.isAbsolute(target)) {
    return toDir(nodePath.relative(projectRoot, target) || ".");
  }
  return resolved
    ? toDir(target)
    : toDir(path.join(input, normalizeSeparators(target)));
};

/** @param {string} projectRoot @param {string} inputDir @param {string} input @param {DiscoveryDirs} directories @param {boolean} resolvedDirs */
function resolveDiscoveryDirs(
  projectRoot,
  inputDir,
  input,
  directories,
  resolvedDirs,
) {
  const output = directories.output
    ? resolveDir(projectRoot, input, directories.output, true, "_site")
    : "./_site/";
  const data = resolveDir(
    projectRoot,
    input,
    directories.data,
    resolvedDirs,
    "_data",
  );
  const includes = resolveDir(
    projectRoot,
    input,
    directories.includes,
    resolvedDirs,
    "_includes",
  );
  const hasDefaultLayouts = existsSync(nodePath.join(inputDir, "_layouts"));
  const layouts = directories.layouts
    ? resolveDir(
        projectRoot,
        input,
        directories.layouts,
        resolvedDirs,
        "_layouts",
      )
    : hasDefaultLayouts
      ? toDir(path.join(input, "_layouts"))
      : undefined;
  return { output, data, includes, layouts };
}

/** @param {string[]} patterns */
const createMatcher = (patterns) =>
  patterns.length ? compileGlobs(patterns) : () => false;

/** @param {string} dir @param {string} input @param {string} fallback */
const dirPrefix = (dir, input, fallback) =>
  dir.startsWith(input) ? dir.slice(input.length) : fallback;

/**
 * @typedef {{ input?: string, output?: string, data?: string, includes?: string, layouts?: string }} DiscoveryDirs
 * @param {{ projectRoot: string, inputDir: string, directories?: DiscoveryDirs, resolvedDirs?: boolean, passthroughCopies?: Record<string, unknown> }} options
 */
export async function discoverProjectFiles({
  projectRoot,
  inputDir,
  directories = {},
  resolvedDirs = false,
  passthroughCopies = {},
}) {
  const relInput = normalizeSeparators(
    nodePath.relative(projectRoot, inputDir),
  );
  const input = toDir(relInput || ".");
  const inputPrefix = stripDotSlash(input);
  const { output, data, includes, layouts } = resolveDiscoveryDirs(
    projectRoot,
    inputDir,
    input,
    directories,
    resolvedDirs,
  );

  const { ignoreFiles, ignored, dependencies } = collectDiscoveryRules({
    projectRoot,
    input,
    output,
    includes,
    layouts,
    data,
  });
  const passthroughGlobs = Object.keys(passthroughCopies).map(
    (source) => passthroughRule(source, projectRoot).glob,
  );
  const excluded = [...ignored, ...passthroughGlobs].map(stripDotSlash);

  const projectFiles = existsSync(inputDir)
    ? (
        await findFiles(
          `${input}**`,
          [...ignored].map(stripDotSlash),
          projectRoot,
        )
      ).sort()
    : [];

  const isDependency = createMatcher([...dependencies]);
  const isPassthrough = createMatcher(passthroughGlobs);
  const layoutDir = layouts || includes;
  /** @param {string} file */
  const toInputRel = (file) => file.slice(input.length);
  const layoutPrefix = dirPrefix(layoutDir, input, "_layouts/");
  const includesPrefix = dirPrefix(includes, input, "_includes/");
  const isLayout = compileGlobs([`${layoutDir}**`]);
  const isInclude = createMatcher(includes !== input ? [`${includes}**`] : []);

  /** @param {(file: string) => boolean} predicate */
  const select = (predicate) => projectFiles.filter(predicate).map(toInputRel);

  return {
    inputPrefix,
    includesPrefix,
    layoutPrefix,
    files: projectFiles.map(toInputRel),
    sources: select(
      (file) => isTemplate(file) && !isDependency(file) && !isPassthrough(file),
    ),
    layoutFiles: select(
      (file) => isTemplate(file) && isLayout(file) && !isPassthrough(file),
    ),
    includeFiles: select((file) => isInclude(file) && !isPassthrough(file)),
    modules: select(
      (file) => /\.js(?:on)?$/.test(file) && !isPassthrough(file),
    ),
    excluded,
    ignoreFiles: [...ignoreFiles].map((rel) =>
      nodePath.resolve(projectRoot, rel),
    ),
  };
}
