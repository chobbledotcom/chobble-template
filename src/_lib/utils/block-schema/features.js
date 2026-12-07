/* jscpd:ignore-start -- block schema declaration data */
import {
  bool,
  INTRO_CONTENT_FIELD,
  md,
  objectList,
  str,
} from "#utils/block-schema/shared.js";

export const type = "features";

export const fields = {
  items: {
    ...objectList("Features", {
      icon: str("Icon (Iconify ID or HTML entity)"),
      icon_label: str("Icon Accessible Label"),
      name: str("Name", { required: true }),
      description: md("Description"),
      style: str("Custom Style"),
    }),
    required: true,
    description:
      "Feature objects. Each: `{icon, icon_label, name, description, style}`. Icons are optional — omit them when every item would repeat a similar symbol.",
  },
  intro_content: INTRO_CONTENT_FIELD,
  style: {
    type: "string",
    default: "ruled",
    description:
      'Presentation style: `"ruled"` (open typographic columns with top hairline dividers, default), `"list"` (compact single-column ruled rows), or `"cards"` (hairline-bordered boxes).',
  },
  columns: {
    type: "string",
    default: "auto",
    description:
      'Desktop column count for `"ruled"` and `"cards"` styles: `"auto"` (responsive auto-fit, default), `"2"`, or `"3"`. Match the column count to the item count so rows divide cleanly.',
  },
  center: {
    ...bool("Centered"),
    default: false,
    description: "If true, centers feature text.",
  },
};

export const docs = {
  summary:
    "Structured grid or list of features with optional icons, names, and descriptions.",
  scss: "src/css/design-system/_feature.scss",
  notes:
    'Pick a `columns` count (`"2"` or `"3"`) or `style: "list"` so the item count divides cleanly into rows rather than leaving an awkward orphan card on the last row.',
  htmlRoot:
    '<ul class="features" role="list"> containing <li><article class="feature"> items',
};

export const example = {
  type: "features",
  intro_content: "## What the template handles",
  columns: "3",
  items: [
    {
      icon: "hugeicons:cube",
      name: "Composable blocks",
      description: "Pages are YAML lists of typed blocks.",
    },
    {
      icon: "hugeicons:shield-01",
      name: "Build-time validation",
      description: "Unknown types or keys fail the build loudly.",
    },
    {
      icon: "hugeicons:file-02",
      name: "Plain HTML output",
      description: "Everything builds to static files with no server runtime.",
    },
  ],
};
/* jscpd:ignore-end */
