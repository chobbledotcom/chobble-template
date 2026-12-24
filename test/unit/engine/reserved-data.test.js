import { describe, expect, test } from "vitest";
import {
  checkReservedData,
  checkReservedPath,
} from "#engine/util/reserved-data.js";

describe("checkReservedPath", () => {
  test("rejects templateEngineOverride, content, collections, and reserved page keys", () => {
    expect(() => checkReservedPath(["templateEngineOverride"], "a.md")).toThrow(
      /Unsupported templateEngineOverride in a\.md/,
    );
    expect(() => checkReservedPath(["content"], "a.md")).toThrow(/content/);
    expect(() => checkReservedPath(["collections"], "a.md")).toThrow(
      /collections/,
    );
    expect(() => checkReservedPath(["page"], "a.md")).toThrow(/page/);
    expect(() => checkReservedPath(["page", "url"], "a.md")).toThrow(
      /page\.url/,
    );
  });

  test("allows custom page subfields and ordinary data paths", () => {
    expect(() => checkReservedPath(["page", "custom"], "a.md")).not.toThrow();
    expect(() => checkReservedPath(["meta", "title"], "a.md")).not.toThrow();
  });
});

describe("checkReservedData", () => {
  test("reports all reserved keys present in a data object", () => {
    expect(() =>
      checkReservedData({ templateEngineOverride: "liquid" }, "b.md"),
    ).toThrow(/Unsupported templateEngineOverride in b\.md/);
    expect(() => checkReservedData({ page: "scalar" }, "b.md")).toThrow(
      /reserved template data: page \(source: b\.md\)/,
    );
    expect(() =>
      checkReservedData(
        { content: "x", collections: {}, page: { date: new Date(), url: "/" } },
        "b.md",
      ),
    ).toThrow(/content, collections, page\.date, page\.url/);
  });

  test("allows custom page metadata and non-reserved keys", () => {
    expect(() =>
      checkReservedData({ title: "Ok", page: { custom: true } }, "b.md"),
    ).not.toThrow();
  });
});
