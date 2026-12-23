import { existsSync } from "node:fs";
import { copyFile, mkdir } from "node:fs/promises";
import { posix as path } from "node:path";
import { BuildError } from "./Errors.js";
import { passthroughRule } from "./Util/FileDiscovery.js";
import { compileGlobs, findFiles } from "./Util/GlobMatcher.js";
import { dirContains } from "./Util/PathNormalizer.js";

function copyRule(source, target) {
  if (target !== true && typeof target !== "string") {
    throw new BuildError(
      `Expected an output path for passthrough copy '${source}'.`,
    );
  }
  return { ...passthroughRule(source), target };
}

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

function destination(file, rule, dirs) {
  const output = path.join(dirs.output, destinationName(file, rule, dirs));
  if (!dirContains(dirs.output, output)) {
    throw new BuildError(
      `Passthrough output must stay inside ${dirs.output}: ${output}`,
    );
  }
  return output;
}

async function copyEntry(source, output, directories) {
  const parent = path.dirname(output);
  try {
    if (!directories.has(parent)) {
      directories.set(parent, mkdir(parent, { recursive: true }));
    }
    await directories.get(parent);
    await copyFile(source, output);
  } catch (error) {
    throw new BuildError(`Could not copy ${source} to ${output}`, error);
  }
}

// Share one iterator so even a large media directory only has a bounded
// number of open files. Each destination directory is created once.
async function writeFiles(plan) {
  const entries = plan.entries();
  const directories = new Map();
  const worker = async () => {
    for (const [output, source] of entries) {
      await copyEntry(source, output, directories);
    }
  };
  await Promise.all(Array.from({ length: Math.min(16, plan.size) }, worker));
}

export default class TemplatePassthrough {
  constructor(config) {
    this.directories = config.directories;
    this.rules = Object.entries(config.passthroughCopies).map(
      ([source, target]) => copyRule(source, target),
    );
    this.globs = this.rules.map((rule) => rule.glob);
    this.watchRoots = this.rules.map((rule) => rule.root);
  }

  #sources(rule, changes) {
    if (!changes.length) {
      if (!rule.files) {
        rule.files = findFiles(rule.glob, [`${this.directories.output}**`]);
      }
      return rule.files;
    }
    if (!rule.matches) rule.matches = compileGlobs([rule.glob]);
    return changes.filter((file) => rule.matches(file) && existsSync(file));
  }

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

  async copyAll(changes) {
    // A favicon can be copied to two destinations. Detect collisions before writing either.
    const plan = new Map();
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
