import { execFileSync } from "node:child_process";
import { path, rootDir } from "#test/test-utils.js";

export const runEngine = (dir) =>
  execFileSync(process.execPath, [path.join(rootDir, "engine/cli.js")], {
    cwd: dir,
    stdio: "pipe",
  });
