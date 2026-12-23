import path from "node:path";
import { validateCssVariables } from "#build/css-variable-validator.js";
import { generateThemeSwitcherContent } from "#build/theme-compiler.js";
import getConfig from "#data/config.js";

/** @param {string} source @param {string} inputPath */
export const compileScss = async (source, inputPath) => {
  const content = getConfig().enable_theme_switcher
    ? `${source}\n\n${generateThemeSwitcherContent()}`
    : source;
  const { compileString } = await import("sass");
  const { css } = compileString(content, {
    loadPaths: [path.dirname(inputPath)],
  });
  validateCssVariables(css, inputPath);
  return css;
};
