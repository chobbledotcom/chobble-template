import { globSync } from "tinyglobby";
import { expect } from "vitest";
import { compileMappedProject } from "#test/test-utils/check-mapped-files.js";
import { runEngine } from "#test/test-utils/run-engine.js";
import { fs, path, rootDir, withTempDir } from "#test/test-utils.js";

const config = `import { configureFileUtils } from "#eleventy/file-utils.js";
export default (config) => {
  configureFileUtils(config);
  return { dir: { input: "src", layouts: "_layouts" } };
};`;

// Place ⟦message fragment⟧ immediately before the offending source token.
// Remove annotations before either tool sees the file. JS string offsets
// are UTF-16 columns, as requested by the content mapper.
const marker = /⟦([^⟧\r\n]+)⟧/g;
const fixture = ([file, annotated]) => {
  const diagnostics = Array.from(annotated.matchAll(marker), (match) => {
    const prefix = annotated.slice(0, match.index).replace(marker, "");
    const lines = prefix.split("\n");
    return {
      location: `${file}(${lines.length},${lines.at(-1).length + 1})`,
      message: match[1],
    };
  });
  return { file, source: annotated.replace(marker, ""), diagnostics };
};

const checkDiagnostics = (dir, { status, output }, expected) => {
  if (!expected.length) {
    expect(status, output).toBe(0);
    expect(output).toBe("");
    return;
  }
  expect(status, output).not.toBe(0);
  const actual = output
    .trimEnd()
    .split(/\r?\n(?!\s)/)
    .map((line) => {
      const [location, message] = line.split(/: error \w+: /, 2);
      return {
        location: path.relative(dir, path.resolve(rootDir, location)),
        message,
      };
    });
  // Match each diagnostic once, regardless of compiler file order.
  const byLocation = (a, b) => a.location.localeCompare(b.location);
  const wanted = expected.map(({ location, message }) => ({
    location,
    message: expect.stringContaining(message),
  }));
  expect(actual.toSorted(byLocation), output).toEqual(
    wanted.toSorted(byLocation),
  );
};

const renderedFiles = (dir) => {
  const site = path.join(dir, "_site");
  return Object.fromEntries(
    globSync("**/*", { cwd: site, onlyFiles: true }).map((file) => [
      file,
      fs.readFileSync(path.join(site, file), "utf8"),
    ]),
  );
};

// One strict compiler run and one engine build per project. A diagnostic
// can correspond to silent blank output, not necessarily a failed build.
export const checkLiquidContract = ({
  files,
  expected,
  assets = {},
  eleventyConfig = config,
}) =>
  withTempDir("liquid-contract", (dir) => {
    const inputs = Object.entries(files).map(fixture);
    const sources = Object.fromEntries(
      inputs.map(({ file, source }) => [file, source]),
    );
    const result = compileMappedProject(
      dir,
      sources,
      { checkJs: false },
      { ".eleventy.js": eleventyConfig, ...assets },
    );
    checkDiagnostics(
      dir,
      result,
      inputs.flatMap(({ diagnostics }) => diagnostics),
    );
    if (expected instanceof RegExp) {
      expect(() => runEngine(dir)).toThrow(expected);
    } else {
      runEngine(dir);
      expect(renderedFiles(dir)).toEqual(expected);
    }
  });
