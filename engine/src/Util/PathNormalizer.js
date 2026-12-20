import { sep } from "node:path";

export const normalizeSeparators = (path) => sep === "/" ? path : path.replaceAll(sep, "/");
