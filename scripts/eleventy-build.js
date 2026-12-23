#!/usr/bin/env node
import { run } from "@chobble/engine/cli";
import { runTool } from "#scripts/lib/run-tool.js";
import { validateSiteData } from "#scripts/site-data.js";

validateSiteData();

const built = await run(process.argv.slice(2));
if (built && runTool("npx", ["pagefind", "--site", "_site"]) !== 0) {
  throw new Error("Pagefind indexing failed");
}
