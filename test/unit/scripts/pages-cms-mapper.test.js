import { join } from "node:path";
import { expect, test } from "vitest";
import { runToolCapture } from "#scripts/lib/run-tool.js";
import { createTempFile, rootDir, withTempDir } from "#test/test-utils.js";

const checkSchema = (schema, consumer) =>
  withTempDir("pages-cms-mapper", (dir) => {
    const project = createTempFile(
      dir,
      "tsconfig.json",
      JSON.stringify({
        extends: "../../tsconfig.strict.json",
        compilerOptions: {
          types: [],
          paths: { "#schema": ["./.pages.yml"] },
        },
        include: ["consumer.ts", ".pages.yml"],
      }),
    );
    createTempFile(dir, ".pages.yml", schema);
    createTempFile(dir, "consumer.ts", consumer);
    return runToolCapture(process.execPath, [
      join(rootDir, "node_modules/typescript/bin/tsc"),
      "--runExternalCode",
      "--pretty",
      "false",
      "-p",
      project,
    ]);
  });

test("CMS component fields enforce required properties and nested lists", () => {
  const result = checkSchema(
    `components:
  offer:
    type: object
    fields:
      - { name: title, type: string, required: true }
      - name: prices
        type: object
        list: true
        fields:
          - { name: amount, type: number, required: true }
          - { name: regions, type: string, list: true }
content:
  - fields:
      - { name: offers, component: offer }`,
    `import type { PagesCMSOffer } from '#schema';
    const simple: PagesCMSOffer = { title: 'Basic' };
    const priced: PagesCMSOffer = { title: 'Pro', prices: [{ amount: 10, regions: ['GB'] }] };
    // @ts-expect-error scalar lists reject a single string
    const invalidRegion: PagesCMSOffer = { title: 'Pro', prices: [{ amount: 10, regions: 'GB' }] };
    // @ts-expect-error title is required
    const missing: PagesCMSOffer = {};
    // @ts-expect-error list entries require numeric amounts
    const invalid: PagesCMSOffer = { title: 'Pro', prices: [{ amount: '10' }] };`,
  );
  expect(result.status, result.output).toBe(0);
});

test.each([
  ["content: [", /\.pages\.yml.*flow sequence/i],
  ["components: {}", /\.pages\.yml.*Expected a PagesCMS content section/],
  ["content: [{ fields: question }]", /\.pages\.yml.*list of CMS fields/],
  [
    "content: [{ fields: [{ name: faq, type: object, fields: { bad: true } }] }]",
    /\.pages\.yml.*list of CMS fields/,
  ],
  [
    "components:\ncontent: [{ fields: [{ name: offers, component: offer }] }]",
    /\.pages\.yml.*Unknown CMS component "offer"/,
  ],
])("reports a schema diagnostic for %s", (schema, diagnostic) => {
  const result = checkSchema(schema, "");
  expect(result.status).not.toBe(0);
  expect(result.output).toMatch(diagnostic);
});

test("an unsupported CMS field fails type checking at the YAML file", () => {
  const result = checkSchema(
    `content:
  - fields:
      - name: offers
        type: object
        fields:
          - { name: title, type: unsupported }`,
    "",
  );
  expect(result.status).not.toBe(0);
  expect(result.output).toMatch(
    /\.pages\.yml.*field "title" of type "unsupported"/,
  );
});
