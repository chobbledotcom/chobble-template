import { expect, test } from "vitest";
import { checkMappedFiles } from "#test/test-utils/check-mapped-files.js";

test("CSS and SCSS share custom properties across themes and partials", () => {
  const result = checkMappedFiles({
    "src/css/theme.css":
      ":root { --accent: red; --space: 1rem; --thème: green; --色: blue; }",
    "src/css/_card.scss": `// var(--not-a-reference)
.card {
  --accent: blue;
  color: VAR(/* theme */ --accent, Var(--fallback));
  border-color: VAR(--thème, var(--色));
  padding: CSS-VAR("space", 4px);
  $size: "sm";
  --space-sm: 1rem;
  gap: css-var("space-" + $size, 4px);
  @include color(VAR(--accent));
  content: "VAR(--literal)";
  margin: var(--size-#{$token});
  &:hover { --accent: green; }
}`,
    "src/css/base.scss": ":root { --fallback: black; }",
  });
  expect(result.status, result.output).toBe(0);
}, 15000);

test("reports each undefined property at the original name, including nested fallbacks", () => {
  const result = checkMappedFiles({
    "src/css/theme.scss":
      ":root { --accent: red; --thème: green; /* --ghost: white; */ }",
    "src/css/card.css": `.card {
  color: VAR(--accent, Var(/* note */ --ghost));
  background: VAR(--Accent);
  border-color: var(--Thème);
  outline-color: var(--色);
}`,
    "src/css/_tokens.scss": `$gap: CSS-VAR("spcae", 4px);
@include /* note */ color(VAR(--typo));
@function gap() { @return css-var("spce"); }
@include color(css-var("color-" + $kind, VAR(--missing)));`,
    "src/css/_comments.scss": `.card { color: var(// note
--missing); }
@include color(// var(--ignored)
  var(--accent, // fallback
    css-var("oops")));`,
  });
  expect(result.status).not.toBe(0);
  expect(result.output).toMatch(/card\.css\(2,39\).*--ghost/);
  expect(result.output).toMatch(/card\.css\(3,19\).*--Accent/);
  expect(result.output).toMatch(/card\.css\(4,21\).*--Thème/);
  expect(result.output).toMatch(/card\.css\(5,22\).*--色/);
  expect(result.output).toMatch(/_tokens\.scss\(1,16\).*--spcae/);
  expect(result.output).toMatch(/_tokens\.scss\(2,31\).*--typo/);
  expect(result.output).toMatch(/_tokens\.scss\(3,36\).*--spce/);
  expect(result.output).toMatch(/_tokens\.scss\(4,46\).*--missing/);
  expect(result.output).toMatch(/_comments\.scss\(2,1\).*--missing/);
  expect(result.output).toMatch(/_comments\.scss\(5,14\).*--oops/);
  expect(result.output).not.toContain("--ignored");
}, 15000);

test("a malformed stylesheet reports a source diagnostic rather than stopping the mapper", () => {
  const result = checkMappedFiles({
    "src/css/broken.scss": ".card {\n  bad css\n}",
  });
  expect(result.status).not.toBe(0);
  expect(result.output).toMatch(/broken\.scss\(2,3\).*Unknown word/);
}, 15000);
