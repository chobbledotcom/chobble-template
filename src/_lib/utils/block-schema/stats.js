/* jscpd:ignore-start -- block schema declaration data */
import {
  INTRO_CONTENT_FIELD,
  objectList,
  str,
} from "#utils/block-schema/shared.js";

export const type = "stats";

export const fields = {
  items: {
    ...objectList("Statistics", {
      value: str("Value", { required: true }),
      label: str("Label", { required: true }),
    }),
    allowPipeDelimitedItems: true,
    required: true,
    description:
      'Stat objects: `{value, label}` or pipe-delimited strings `"value|label"`.',
  },
  intro_content: INTRO_CONTENT_FIELD,
  style: {
    type: "string",
    default: "ledger",
    description:
      'Presentation style: `"ledger"` (equal-width row with vertical hairline rules, default), `"stacked"` (centered wrap), or `"inline"` (compact horizontal strip).',
  },
};

export const docs = {
  summary:
    "Key figures rendered as a ruled ledger, stacked group, or inline strip.",
  scss: "src/css/design-system/_stats.scss",
  htmlRoot: '<dl class="stats">',
};

export const example = {
  type: "stats",
  items: [
    { value: "40+", label: "Block types" },
    { value: "2", label: "Static form targets" },
    { value: "0", label: "Servers to run" },
  ],
};
/* jscpd:ignore-end */
