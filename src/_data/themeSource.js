import { readFileSync } from "node:fs";
import { join, SRC_DIR } from "#lib/paths.js";
import { parseBodyClasses } from "#utils/theme.js";

const themePath = join(SRC_DIR, "css", "theme.scss");

export default () => {
  const scss = readFileSync(themePath, "utf8");
  return { scss, bodyClasses: parseBodyClasses(scss) };
};
