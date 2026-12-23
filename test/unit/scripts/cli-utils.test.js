import { describe, expect, test, vi } from "vitest";
import {
  COMMON_OPTIONS_HELP,
  logErrors,
  usageError,
} from "#scripts/cli-utils.js";

describe("logErrors", () => {
  test("returns false and prints nothing for an empty error list", () => {
    const errorSpy = vi
      .spyOn(console, "error")
      .mockImplementation(() => undefined);

    expect(logErrors([])).toBe(false);
    expect(errorSpy).not.toHaveBeenCalled();
    errorSpy.mockRestore();
  });

  test("returns true and labels failures with their page paths", () => {
    const errorSpy = vi
      .spyOn(console, "error")
      .mockImplementation(() => undefined);
    const errors = [{ pagePath: "/news/", error: "timed out" }];

    expect(logErrors(errors)).toBe(true);
    expect(errorSpy).toHaveBeenCalledWith("  /news/: timed out");
    errorSpy.mockRestore();
  });
});

describe("usageError", () => {
  test("prints the message and usage to stderr, then exits 1", () => {
    const errorSpy = vi
      .spyOn(console, "error")
      .mockImplementation(() => undefined);
    const exitSpy = vi
      .spyOn(process, "exit")
      .mockImplementation(() => undefined);

    usageError("No page path provided", "usage text");

    expect(errorSpy).toHaveBeenCalledWith("Error: No page path provided");
    expect(errorSpy).toHaveBeenCalledWith("usage text");
    expect(exitSpy).toHaveBeenCalledWith(1);
    errorSpy.mockRestore();
    exitSpy.mockRestore();
  });
});

describe("COMMON_OPTIONS_HELP", () => {
  test("documents every shared option flag", () => {
    for (const flag of [
      "--help",
      "--output",
      "--base-url",
      "--timeout",
      "--serve",
      "--port",
    ]) {
      expect(COMMON_OPTIONS_HELP).toContain(flag);
    }
  });
});
