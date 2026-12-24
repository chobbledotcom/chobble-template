import { existsSync } from "node:fs";
import { copyFile, mkdir } from "node:fs/promises";
import { posix as path } from "node:path";
import { BuildError, withBuildErrorAsync } from "#engine/errors.js";
import { passthroughRule } from "#engine/util/file-discovery.js";
import { compileGlobs, findFiles } from "#engine/util/glob-matcher.js";
import { getOrCreate } from "#engine/util/helpers.js";
import { dirContains } from "#engine/util/path-normalizer.js";

/**
 * @typedef {import("#engine/template-config.js").RuntimeConfig} RuntimeConfig
 * @typedef {ReturnType<typeof passthroughRule> & { target: string | true, files?: Promise<string[]>, matches?: (file: string) => boolean }} CopyRule
 */

/**
 * @param {string} source
 * @param {unknown} target
 * @returns {CopyRule}
 */
function copyRule(source, target) {
  if (target !== true && typeof target !== "string") {
    throw new BuildError(
      `Expected an output path for passthrough copy '${source}'.`,
    );
  }
  return { ...passthroughRule(source), target };
}

/**
 * @param {string} file
 * @param {CopyRule} rule
 * @param {RuntimeConfig["directories"]} dirs
 */
function destinationName(file, rule, dirs) {
  if (rule.target === true) {
    return file.startsWith(dirs.input) ? file.slice(dirs.input.length) : file;
  }
  // A leading slash denotes the site root, not the filesystem root.
  const target = rule.target.replace(/^\/+/, "");
  if (rule.directory) {
    return path.join(target, path.relative(rule.input, file));
  }
  if (rule.dynamic || rule.target.endsWith("/")) {
    return path.join(target, path.basename(file));
  }
  return target;
}

/**
 * @param {string} file
 * @param {CopyRule} rule
 * @param {RuntimeConfig["directories"]} dirs
 */
function destination(file, rule, dirs) {
  const output = path.join(dirs.output, destinationName(file, rule, dirs));
  if (!dirContains(dirs.output, output)) {
    throw new BuildError(
      `Passthrough output must stay inside ${dirs.output}: ${output}`,
    );
  }
  return output;
}

/**
 * @param {string} source
 * @param {string} output
 * @param {Map<string, Promise<string | undefined>>} directories
 */
async function copyEntry(source, output, directories) {
  const parent = path.dirname(output);
  await withBuildErrorAsync(
    `Could not copy ${source} to ${output}`,
    async () => {
      await getOrCreate(directories, parent, () =>
        mkdir(parent, { recursive: true }),
      );
      await copyFile(source, output);
    },
  );
}

// Share one iterator so even a large media directory only has a bounded
// number of open files. Each destination directory is created once.
/** @type {() => Map<string, Promise<string | undefined>>} */
const emptyDirMap = () => new Map();
/** @type {() => Map<string, string>} */
const emptyPlanMap = () => new Map();

/** @param {Map<string, string>} plan */
async function writeFiles(plan) {
  const entries = plan.entries();
  const directories = emptyDirMap();
  const worker = async () => {
    for (const [output, source] of entries) {
      await copyEntry(source, output, directories);
    }
  };
  await Promise.all(Array.from({ length: Math.min(16, plan.size) }, worker));
}

export default class TemplatePassthrough {
  /** @param {RuntimeConfig} config */
  constructor(config) {
    this.directories = config.directories;
    this.rules = Object.entries(config.passthroughCopies).map(
      ([source, target]) => copyRule(source, target),
    );
    this.globs = this.rules.map((rule) => rule.glob);
    this.watchRoots = this.rules.map((rule) => rule.root);
  }

  /**
   * @param {CopyRule} rule
   * @param {string[]} changes
   */
  #sources(rule, changes) {
    if (!changes.length) {
      if (!rule.files) {
        rule.files = findFiles(rule.glob, [`${this.directories.output}**`]);
      }
      return rule.files;
    }
    if (!rule.matches) rule.matches = compileGlobs([rule.glob]);
    return changes.filter((file) => rule.matches?.(file) && existsSync(file));
  }

  /**
   * @param {Map<string, string>} plan
   * @param {string[]} files
   * @param {CopyRule} rule
   */
  #addRuleToPlan(plan, files, rule) {
    for (const file of files) {
      const output = destination(file, rule, this.directories);
      const previous = plan.get(output);
      if (previous && previous !== file) {
        throw new BuildError(
          `Both ${previous} and ${file} would copy to ${output}`,
        );
      }
      plan.set(output, file);
    }
  }

  /** @param {string[]} changes */
  async copyAll(changes) {
    // A favicon can be copied to two destinations. Detect collisions before writing either.
    const plan = emptyPlanMap();
    if (!this.rules.length) return plan;
    const matches = await Promise.all(
      this.rules.map((rule) => this.#sources(rule, changes)),
    );
    for (const [index, files] of matches.entries()) {
      this.#addRuleToPlan(plan, files, this.rules[index]);
    }
    await writeFiles(plan);
    return plan;
  }
}
