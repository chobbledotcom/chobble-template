#!/usr/bin/env node
import { run } from "@chobble/engine/cli";
import {
  calculateAverageCpuUsage,
  formatAverageCpuUsage,
  getCpuSnapshot,
} from "#scripts/build-metrics.js";
import { runTool } from "#scripts/lib/run-tool.js";
import { validateSiteData } from "#scripts/site-data.js";

const cpuStart = getCpuSnapshot();
validateSiteData();

if (await run(process.argv.slice(2))) {
  console.log("\nRunning Pagefind indexer...");
  if (runTool("npx", ["pagefind", "--site", "_site"]) !== 0) {
    throw new Error("Pagefind indexing failed");
  }
  console.log("Pagefind indexing complete\n");
  const usage = calculateAverageCpuUsage(cpuStart, getCpuSnapshot());
  console.log(formatAverageCpuUsage(usage));
}
