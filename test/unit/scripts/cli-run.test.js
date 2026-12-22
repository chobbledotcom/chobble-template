import { resolve } from "node:path";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import * as browser from "#media/browser-utils.js";
import * as audits from "#media/lighthouse.js";
import * as captures from "#media/screenshot.js";
import { lighthouseMain as audit } from "#scripts/lighthouse.js";
import { screenshotMain as capture } from "#scripts/screenshot.js";
import { captureCliFailure, noop, rootDir } from "#test/test-utils.js";

const originalExitCode = process.exitCode;
beforeEach(() => {
  process.exitCode = 0;
  vi.spyOn(console, "log").mockImplementation(noop);
});
afterEach(() => {
  process.exitCode = originalExitCode;
  vi.restoreAllMocks();
});

test.each([
  [capture, "--help", "--all-viewports"],
  [audit, "-h", "--threshold"],
  [capture, "--list-viewports", "mobile:"],
  [audit, "--list-categories", "accessibility"],
])("%s prints %s without needing a page or server", async (main, flag, text) => {
  await main([flag, "--serve", "missing"]);
  expect(console.log).toHaveBeenCalledWith(expect.stringContaining(text));
});

test.each([
  [capture, [], "No page path provided"],
  [audit, ["--serve", "definitely-missing-dir", "/"], "Directory not found"],
  [capture, ["-a", "/", "/news/"], "exactly one page"],
  [capture, ["-a", "-o", "one.png", "/"], "--output"],
  [capture, ["-o", "one.png", "/", "/news/"], "--output"],
  [audit, ["-p", "-o", "one.html", "/", "/news/"], "--output"],
  [audit, ["--threshold", "seo=101", "/"], "Invalid threshold"],
])("%s rejects %j before starting Chrome", async (main, args, message) => {
  const { errors, exitError } = await captureCliFailure(() => main(args));
  expect(exitError).toBe("exit:1");
  expect(errors[0]).toContain(message);
});

test("a single screenshot resolves relative directories and applies flags", async () => {
  const shot = vi.spyOn(captures, "screenshot").mockResolvedValue({});
  await capture([
    "-v",
    "mobile",
    "-t",
    "2500",
    "-d",
    "out",
    "-u",
    "http://localhost:9",
    "/news/",
  ]);
  expect(shot).toHaveBeenCalledWith(
    "/news/",
    expect.objectContaining({
      viewport: "mobile",
      timeout: 2500,
      outputDir: resolve("out"),
      baseUrl: "http://localhost:9",
    }),
  );
});

test("a failed capture propagates after the temporary server closes", async () => {
  const stop = vi.fn();
  const baseUrl = "http://localhost:4321";
  const serve = vi
    .spyOn(browser, "startServer")
    .mockResolvedValue({ baseUrl, stop });
  const shot = vi
    .spyOn(captures, "screenshot")
    .mockRejectedValue(new Error("navigation failed"));
  await expect(
    capture(["--serve", rootDir, "--port", "0", "/"]),
  ).rejects.toThrow("navigation failed");
  expect(serve).toHaveBeenCalledWith(rootDir, 0);
  expect(shot).toHaveBeenCalledWith("/", expect.objectContaining({ baseUrl }));
  expect(stop).toHaveBeenCalledOnce();
});

test("all viewports reports the failing viewport alongside saved captures", async () => {
  vi.spyOn(captures, "screenshotAllViewports").mockResolvedValue({
    results: [{ viewport: "desktop", path: "home.png" }],
    errors: [{ pagePath: "/", viewport: "mobile", error: "timed out" }],
  });
  const { errors } = await captureCliFailure(() => capture(["-a", "-p", "/"]));
  expect(console.log).toHaveBeenCalledWith("  desktop: home.png");
  expect(errors).toContain("  mobile: timed out");
  expect(process.exitCode).toBe(1);
});

test("multiple paths select batch mode even without --pages", async () => {
  vi.spyOn(captures, "screenshotMultiple").mockResolvedValue({
    results: [{ url: "http://localhost:9/", path: "home.png" }],
    errors: [],
  });
  await capture(["/", "/news/"]);
  expect(console.log).toHaveBeenCalledWith("  http://localhost:9/: home.png");
  expect(process.exitCode).toBe(0);
});

const report = {
  url: "http://localhost:9/",
  path: "report.json",
  scores: { seo: 0.82, performance: null },
  thresholds: {
    passed: false,
    failures: [{ category: "seo", actual: 82, expected: 90 }],
  },
};

test("repeated categories and threshold percentages drive a single audit", async () => {
  const run = vi.spyOn(audits, "lighthouse").mockResolvedValue(report);
  const { errors } = await captureCliFailure(() =>
    audit([
      "-c",
      "seo",
      "-c",
      "performance",
      "--threshold",
      "seo=90",
      "--threshold",
      "performance=50",
      "-f",
      "json",
      "-d",
      rootDir,
      "-o",
      report.path,
      "/",
    ]),
  );
  expect(run).toHaveBeenCalledWith(
    "/",
    expect.objectContaining({
      onlyCategories: ["seo", "performance"],
      thresholds: { seo: 0.9, performance: 0.5 },
      format: "json",
      outputDir: rootDir,
      outputPath: report.path,
    }),
  );
  expect(console.log).toHaveBeenCalledWith("  performance: N/A");
  expect(errors).toContain("  seo: 82 < 90");
  expect(process.exitCode).toBe(1);
});

test("--pages with one path propagates batch threshold failures", async () => {
  vi.spyOn(audits, "lighthouseMultiple").mockResolvedValue({
    results: [report],
    errors: [],
  });
  await captureCliFailure(() => audit(["-p", "--threshold", "seo=90", "/"]));
  expect(console.log).toHaveBeenCalledWith("  seo: 82");
  expect(process.exitCode).toBe(1);
});
