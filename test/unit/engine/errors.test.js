import { describe, expect, test, vi } from "vitest";
import {
  BuildError,
  causes,
  formatError,
  pendingContentPage,
  readErrorField,
  TemplateContentPrematureUseError,
  withBuildError,
  withBuildErrorAsync,
} from "#engine/errors.js";

describe("BuildError and TemplateContentPrematureUseError", () => {
  test("sets name and optional cause", () => {
    const plain = new BuildError("failed");
    expect(plain.name).toBe("BuildError");
    expect(plain.cause).toBeUndefined();

    const root = new Error("root");
    const wrapped = new BuildError("outer", root);
    expect(wrapped.cause).toBe(root);

    const page = { inputPath: "./index.md" };
    const premature = new TemplateContentPrematureUseError("too early", page);
    expect(premature.name).toBe("TemplateContentPrematureUseError");
    expect(premature.page).toBe(page);
  });
});

describe("readErrorField", () => {
  test("reads present fields from objects and returns undefined otherwise", () => {
    expect(readErrorField({ code: "ENOENT" }, "code")).toBe("ENOENT");
    expect(readErrorField({ code: "ENOENT" }, "port")).toBeUndefined();
    expect(readErrorField(null, "code")).toBeUndefined();
    expect(readErrorField("boom", "code")).toBeUndefined();
  });
});

describe("withBuildError helpers", () => {
  test("returns values on success and wraps thrown errors with string or lazy message", () => {
    expect(withBuildError("nope", () => 42)).toBe(42);
    expect(() =>
      withBuildError("sync failed", () => {
        throw new Error("inner");
      }),
    ).toThrow(BuildError);
    expect(() =>
      withBuildError(
        () => "lazy sync",
        () => {
          throw new Error("inner");
        },
      ),
    ).toThrow("lazy sync");
  });

  test("wraps async rejections with string or lazy message", async () => {
    await expect(withBuildErrorAsync("nope", async () => "ok")).resolves.toBe(
      "ok",
    );
    await expect(
      withBuildErrorAsync("async failed", async () => {
        throw new Error("inner");
      }),
    ).rejects.toThrow("async failed");
    await expect(
      withBuildErrorAsync(
        () => "lazy async",
        async () => {
          throw new Error("inner");
        },
      ),
    ).rejects.toThrow("lazy async");
  });
});

describe("causes and pendingContentPage", () => {
  test("walks native cause and Liquid originalError chains without looping on cycles", () => {
    const page = { inputPath: "./post.md" };
    const premature = new TemplateContentPrematureUseError("early", page);
    const liquidLike = { message: "render", originalError: premature };
    const outer = new BuildError("outer", liquidLike);
    expect(Array.from(causes(outer))).toEqual([outer, liquidLike, premature]);
    expect(pendingContentPage(outer)).toBe(page);
    expect(pendingContentPage(new Error("other"))).toBeUndefined();

    const cyclic = { message: "loop" };
    Object.assign(cyclic, { cause: cyclic });
    expect(Array.from(causes(cyclic))).toEqual([cyclic]);
    expect(Array.from(causes("text"))).toEqual(["text"]);
  });
});

describe("formatError", () => {
  test("formats nested causes, labels non-Error roots, omits duplicate messages, and includes frames", () => {
    const root = new TypeError("bad input");
    const wrapped = new BuildError("outer failure", root);
    const formatted = formatError(wrapped);
    expect(formatted).toContain("outer failure");
    expect(formatted).toContain("bad input (via TypeError)");
    expect(formatted).toContain("    at ");

    const duplicate = new BuildError(
      "bad value, file:index.md",
      new Error("bad value"),
    );
    expect(formatError(duplicate).split("\n")[0]).toBe(
      "bad value, file:index.md",
    );
    expect(formatError(duplicate)).not.toContain("\nbad value\n");

    const buildRoot = new BuildError("clean build error");
    expect(formatError(buildRoot)).toBe("clean build error");
    expect(formatError("")).toBe("");
    expect(formatError({ message: "no stack" })).toBe("no stack");
  });

  test("logs cause details when debug logging is enabled", () => {
    const log = Object.assign(vi.fn(), { enabled: true });
    const boom = new Error("debug boom");
    expect(formatError(boom, log)).toBe("debug boom");
    expect(log).toHaveBeenCalledWith("%s", boom.stack);
    expect(formatError({ message: "plain cause" }, log)).toBe("plain cause");
    expect(log).toHaveBeenCalledWith("%s", "plain cause");
  });
});
