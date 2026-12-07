/* jscpd:ignore-start -- block schema declaration data */
import {
  INTRO_CONTENT_FIELD,
  md,
  objectList,
  str,
} from "#utils/block-schema/shared.js";

export const type = "key-values";

export const containerWidth = "narrow";

export const fields = {
  intro_content: INTRO_CONTENT_FIELD,
  items: {
    ...objectList("Rows", {
      key: str("Label", { required: true }),
      value: md("Detail", { required: true }),
    }),
    required: true,
    description:
      "Ordered `{key, value}` pairs rendered as ruled two-column definition rows. `value` supports markdown.",
  },
};

export const docs = {
  summary:
    "Ruled two-column definition list for pricing terms, opening hours, technical specs, or schedules.",
  scss: "src/css/design-system/_key-values.scss",
  htmlRoot: '<dl class="key-values">',
};

export const example = {
  type: "key-values",
  intro_content: "## Site details",
  items: [
    {
      key: "Output format",
      value: "Static HTML, CSS, and JavaScript in `_site/`.",
    },
    {
      key: "Forms",
      value: "Posts to an external form endpoint; no backend server.",
    },
    { key: "Licence", value: "MIT." },
  ],
};
/* jscpd:ignore-end */
