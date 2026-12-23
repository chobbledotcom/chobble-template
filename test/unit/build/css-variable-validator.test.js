import { compileString } from "sass";
import { describe, expect, test } from "vitest";
import { validateCssVariables } from "#build/css-variable-validator.js";

describe("validateCssVariables", () => {
  test("accepts VAR(), nested fallbacks, non-ASCII identifiers, comments, and strings", () => {
    const css = `
      /* var(--commented-out) */
      :root {
        --accent: red;
        --Fallback: blue;
        --thème: green;
        --色: purple;
      }
      .card {
        opacity: 1;
        width: calc(100% - var(--accent));
        color: VAR(/* note */ --accent, Var(--Fallback, 1px));
        border-color: var(--thème, VAR(--色));
        content: "var(--inside-string)";
        margin: var(123);
        padding: var(--accent + 1px);
        letter-spacing: var("ignored");
      }
      @supports (color: VAR(--accent)) {
        .card { background: var(--色); }
      }
    `;
    expect(() => validateCssVariables(css, "bundle.scss")).not.toThrow();
  });

  test("preserves case-sensitive custom-property names and catches VAR() and non-ASCII typos", () => {
    const css = `
      :root {
        --accent: red;
        --thème: green;
      }
      .card {
        color: VAR(--Accent);
        background: var(--accent, VAR(--Thème));
        border-color: var(--色);
      }
      @supports (color: VAR(--missing-atrule)) {
        .card { outline: none; }
      }
    `;
    expect(() => validateCssVariables(css, "bundle.scss")).toThrow(
      /4 undefined CSS variable\(s\) in bundle\.scss:[\s\S]*--Accent[\s\S]*--missing-atrule[\s\S]*--Thème[\s\S]*--色/,
    );
  });

  test("validates Sass-interpolated and css-var() properties after compilation", () => {
    const validScss = `
      @function css-var($name, $fallback: null) {
        @if $fallback != null { @return var(--#{$name}, #{$fallback}); }
        @return var(--#{$name});
      }
      $token: "sm";
      :root { --size-sm: 1rem; --thème-gap: 2rem; }
      .box {
        margin: var(--size-#{$token});
        padding: css-var("thème-gap", 4px);
      }
    `;
    expect(() =>
      validateCssVariables(compileString(validScss).css, "theme.scss"),
    ).not.toThrow();

    const invalidScss = `
      $token: "xl";
      :root { --size-sm: 1rem; }
      .box { margin: var(--size-#{$token}); }
    `;
    expect(() =>
      validateCssVariables(compileString(invalidScss).css, "theme.scss"),
    ).toThrow(/--size-xl/);
  });
});
