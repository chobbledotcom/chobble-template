import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import esbuild from "esbuild";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import YAML from "yaml";
import { ROOT_DIR } from "#lib/paths.js";

const PAGES_CMS_REPO = "https://github.com/pages-cms/pages-cms";
const PAGES_CMS_CACHE = "/tmp/pages-cms-validation-cache";
const SCHEMA_REL_PATH = path.join("src", "shared", "configuration-schema.ts");
const TEMP_SCHEMA_PATH = path.join(
  ROOT_DIR,
  ".cache",
  "pages-cms-configuration-schema.mjs",
);

/**
 * Validates .pages.yml against the actual Pages CMS config schema.
 *
 * Clones the pages-cms source code, bundles its Zod v4 ConfigurationSchema
 * with esbuild (resolving `#/*` into the clone, stubbing deployment plugins,
 * and pointing `zod` at our local `zod/v4`), and validates our `.pages.yml`.
 */
describe("pages.yml validation against Pages CMS schema", () => {
  const state = { ConfigSchema: null, skip: false };

  beforeAll(async () => {
    const schemaEntry = path.join(PAGES_CMS_CACHE, SCHEMA_REL_PATH);
    if (!fs.existsSync(schemaEntry)) {
      fs.rmSync(PAGES_CMS_CACHE, { recursive: true, force: true });
      const clone = spawnSync(
        "git",
        ["clone", "--depth", "1", PAGES_CMS_REPO, PAGES_CMS_CACHE],
        { stdio: "pipe", timeout: 120_000, encoding: "utf8" },
      );
      if (clone.error || clone.status !== 0) {
        const detail =
          clone.error?.message ||
          clone.stderr?.trim() ||
          `exit ${clone.status}`;
        // Offline local runs skip with a warning; CI has network, so there
        // a clone failure must fail the suite rather than silently skip
        // schema validation forever.
        if (process.env.CI) {
          throw new Error(`Cloning ${PAGES_CMS_REPO} failed: ${detail}`);
        }
        console.warn(
          "Skipping Pages CMS schema validation: clone failed (offline?)",
        );
        state.skip = true;
        return;
      }
      if (!fs.existsSync(schemaEntry)) {
        throw new Error(
          `Cloned ${PAGES_CMS_REPO}, but ${SCHEMA_REL_PATH} is missing. Update the harness for the upstream layout.`,
        );
      }
    }

    fs.mkdirSync(path.dirname(TEMP_SCHEMA_PATH), { recursive: true });
    await esbuild.build({
      entryPoints: [schemaEntry],
      bundle: true,
      format: "esm",
      platform: "node",
      outfile: TEMP_SCHEMA_PATH,
      plugins: [
        {
          name: "pages-cms-resolve",
          setup(build) {
            build.onResolve({ filter: /^#\// }, (args) => {
              const target = path.join(
                PAGES_CMS_CACHE,
                "src",
                args.path.slice(2),
              );
              return { path: fs.existsSync(target) ? target : `${target}.ts` };
            });
            build.onResolve(
              { filter: /^#pagescms\/deployment\/client$/ },
              () => ({ path: "pagescms-client-stub", namespace: "stub" }),
            );
            build.onLoad({ filter: /.*/, namespace: "stub" }, () => ({
              contents:
                "export default { fields: {}, plugins: [], schemaContributions: [] };",
            }));
            // Pages CMS 3.7+ imports date-fns and culori/fn inside schema-adjacent
            // helpers (custom timezone+format checks, color field parsing). Stub
            // them fail-closed so schema validation breaks loudly if a field ever
            // exercises those paths without installing Pages CMS's full app deps.
            const failClosedExports = {
              "date-fns": ["format", "isValid", "parse"],
              "@date-fns/tz": ["TZDateMini", "tzOffset"],
              "culori/fn": [
                "convertHslToRgb",
                "convertHsvToRgb",
                "convertLabToLch",
                "convertLchToLab",
                "convertOklabToRgb",
                "convertRgbToHsl",
                "convertRgbToHsv",
                "convertRgbToOklab",
                "parseHex",
                "serializeHex",
                "serializeHex8",
              ],
            };
            build.onResolve(
              { filter: /^(?:date-fns|@date-fns\/tz|culori\/fn)$/ },
              (args) => ({
                path: args.path,
                namespace: "fail-closed-stub",
              }),
            );
            build.onLoad(
              { filter: /.*/, namespace: "fail-closed-stub" },
              (args) => ({
                contents: [
                  `const unsupported = () => { throw new Error(${JSON.stringify(`${args.path} unavailable in Pages CMS schema harness`)}); };`,
                  ...failClosedExports[args.path].map(
                    (name) => `export const ${name} = unsupported;`,
                  ),
                ].join("\n"),
              }),
            );
            build.onResolve({ filter: /^zod$/ }, () => ({
              path: "zod/v4",
              external: true,
            }));
          },
        },
      ],
    });

    const mod = await import(pathToFileURL(TEMP_SCHEMA_PATH).href);
    state.ConfigSchema = mod.ConfigurationSchema;
  }, 180_000);

  afterAll(() => {
    fs.rmSync(TEMP_SCHEMA_PATH, { force: true });
  });

  test(".pages.yml passes Pages CMS config schema validation", () => {
    if (state.skip) return;
    const pagesYmlContent = fs.readFileSync(
      path.join(ROOT_DIR, ".pages.yml"),
      "utf8",
    );
    const config = YAML.parse(pagesYmlContent);
    const result = state.ConfigSchema.safeParse(config);

    if (!result.success) {
      const messages = result.error.issues.map((issue) => {
        const loc = issue.path.join(".");
        return `  [${issue.code}] ${loc}: ${issue.message}`;
      });
      throw new Error(
        `.pages.yml validation failed with ${result.error.issues.length} error(s):\n${messages.join("\n")}`,
      );
    }

    expect(result.success).toBe(true);
  });
});
