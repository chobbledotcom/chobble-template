import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { compact, unique } from "#utils/fp/array.js";

/**
 * @param {string} repo
 * @param {string[]} args
 * @returns {string | undefined}
 */
const runGit = (repo, args) => {
  const result = execFileSync(
    "git",
    ["-C", repo, "--literal-pathspecs", "log", ...args],
    {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
      timeout: 5000,
    },
  );
  const trimmed = result.trim();
  return trimmed === "" ? undefined : trimmed;
};

/** @typedef {{ updated: string, readonly published: string }} GitDates */

/** @param {string | null | undefined} inputPath @returns {GitDates | null} */
export const datesFor = (inputPath) => {
  if (!inputPath) return null;

  /**
   * The sitemap only reads updated. Walk the rename history only when a
   * consumer asks for published, starting at the same revision we observed.
   * @param {string} repo
   * @param {string} file
   */
  const datesForPath = (repo, file) => {
    const latest = runGit(repo, ["-1", "--format=%H %aI", "--", file]);
    if (!latest) return null;
    const [revision, updated] = latest.split(" ");
    return {
      updated,
      get published() {
        const additions = runGit(repo, [
          "--follow",
          "--diff-filter=A",
          "--format=%aI",
          revision,
          "--",
          file,
        ]);
        return additions
          ? additions.slice(additions.lastIndexOf("\n") + 1)
          : updated;
      },
    };
  };

  const path = inputPath.replace(/^\.\//, "");
  const paths = path.startsWith("src/") ? [path, path.slice(4)] : [path];

  // These are checkout roots (including worktrees), not arbitrary
  // subdirectories. Resolve relative to the site being built.
  const repos = unique(
    compact([process.env.GIT_DATES_REPO, ".", "../source"]).map((repo) =>
      resolve(repo),
    ),
  );
  const candidates = repos
    .filter((repo) => existsSync(resolve(repo, ".git")))
    .flatMap((repo) => paths.map((file) => [repo, file]));
  for (const [repo, file] of candidates) {
    const dates = datesForPath(repo, file);
    if (dates) return dates;
  }
  return null;
};

/** @param {string | null | undefined} iso */
export const formatIso = (iso) => {
  if (!iso) return "";
  return new Date(iso).toISOString().slice(0, 10);
};
