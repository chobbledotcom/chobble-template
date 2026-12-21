import path from "node:path";
import { validateCssVariables } from "#build/css-variable-validator.js";
import { generateThemeSwitcherContent } from "#build/theme-compiler.js";
import getConfig from "#data/config.js";

/** @param {import("#lib/types").UserConfig} eleventyConfig */
export const configureScss = (eleventyConfig) => {
  eleventyConfig.addWatchTarget("./src/css/");
  eleventyConfig.stylesheet = {
    name: "css/design-system-bundle",
    compile: async (source, inputPath) => {
      const content = getConfig().enable_theme_switcher
        ? `${source}\n\n${generateThemeSwitcherContent()}`
        : source;
      const { compileString } = await import("sass");
      const { css } = compileString(content, {
        loadPaths: [path.dirname(inputPath)],
      });
      validateCssVariables(css, inputPath);
      return css;
    },
  };
};
