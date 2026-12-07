import fs from "node:fs";
import path from "node:path";

const testSitesRoot = path.join(import.meta.dirname, ".test-sites");

/**
 * Gives each Vitest run its own subdirectory under test/.test-sites so
 * parallel suites (unit and integration) never race during teardown.
 * Returns the teardown callback that removes this run's directory and
 * prunes the shared root when no sibling run still owns a directory there.
 */
export const setup = () => {
  fs.mkdirSync(testSitesRoot, { recursive: true });
  const runDir = fs.mkdtempSync(path.join(testSitesRoot, "run-"));
  process.env.TEST_SITES_DIR = runDir;

  return async () => {
    fs.rmSync(runDir, { recursive: true, force: true });
    await fs.promises.rmdir(testSitesRoot).catch((error) => {
      const code = /** @type {NodeJS.ErrnoException} */ (error).code;
      if (code !== "ENOENT" && code !== "ENOTEMPTY") throw error;
    });
  };
};
