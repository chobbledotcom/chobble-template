import { describe, expect, test } from "vitest";
import { parseIsoDate } from "#engine/util/date-parse.js";

describe("parseIsoDate", () => {
  test.each([
    ["2024-02-29", "2024-02-29T00:00:00.000Z"],
    ["0099-01-02", "0099-01-02T00:00:00.000Z"],
    ["2024-02-29 12:30", "2024-02-29T12:30:00.000Z"],
    ["2024-03-01T24:00:00Z", "2024-03-02T00:00:00.000Z"],
    ["20240229T003015.1+01", "2024-02-28T23:30:15.100Z"],
    ["2024-12-31T23:45:00,123456-00:30", "2025-01-01T00:15:00.123Z"],
  ])("parses %s to %s", (input, expected) => {
    expect(parseIsoDate(input, "post.md").toISOString()).toBe(expected);
  });

  test.each([
    "not-a-date",
    "-000000-01-01",
    "2023-02-29",
    "2024-04-31T23:30-02",
    "2024-03-01T25:00",
    "2024-03-01T12:00+24:00",
    "2024-03-01T24:01",
    "+999999-01-01T00:00Z",
  ])("rejects invalid date string %s with source path", (input) => {
    expect(() => parseIsoDate(input, "post.md")).toThrow(/post\.md/);
  });
});
