import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import YAML from "yaml";
import { withTempDirAsync } from "#test/test-utils.js";

const mocks = vi.hoisted(() => ({
  loadCmsConfig: vi.fn(),
  mainPromise: undefined,
}));

vi.mock("#scripts/customise-cms/config.js", async (original) => ({
  ...(await original()),
  loadCmsConfig: mocks.loadCmsConfig,
}));

vi.mock("#scripts/customise-cms/writer.js", async (original) => ({
  ...(await original()),
  runWithErrorHandling: (main) => {
    mocks.mainPromise = main();
  },
}));

const CONFIG = {
  collections: ["pages", "snippets"],
  features: {
    permalinks: false,
    redirects: false,
    faqs: false,
    galleries: false,
    external_navigation_urls: false,
    no_index: false,
  },
  hasSrcFolder: true,
  customBlocksCollections: [],
};

const runGenerator = async () => {
  await import("#scripts/customise-cms/generate-full.js");
  if (!mocks.mainPromise) throw new Error("Generator main did not run");
  return mocks.mainPromise;
};

beforeEach(() => {
  vi.resetModules();
  vi.unstubAllEnvs();
  mocks.loadCmsConfig.mockReset();
  mocks.mainPromise = undefined;
  vi.spyOn(console, "log").mockImplementation(() => undefined);
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

describe("generate-full", () => {
  test("writes the saved collections to the requested YAML path", async () =>
    withTempDirAsync("generate-full", async (tempDir) => {
      const outputPath = join(tempDir, "generated.pages.yml");
      vi.stubEnv("PAGES_YML_OUTPUT_PATH", outputPath);
      mocks.loadCmsConfig.mockResolvedValue(CONFIG);

      await runGenerator();

      const { content } = YAML.parse(await readFile(outputPath, "utf8"));
      const collections = content.filter((item) => item.type === "collection");
      expect(collections.map((item) => item.name).sort()).toEqual(
        CONFIG.collections,
      );
    }));

  test("fails when no saved CMS configuration exists", async () => {
    mocks.loadCmsConfig.mockResolvedValue(null);

    await expect(runGenerator()).rejects.toThrow(
      "No saved cms_config found in site.json",
    );
  });
});
