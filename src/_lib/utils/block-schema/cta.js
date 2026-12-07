/* jscpd:ignore-start -- block schema declaration data */
import { buttonFields, md, objectField } from "#utils/block-schema/shared.js";

export const type = "cta";

export const fields = {
  content: {
    ...md("Content"),
    required: true,
    description: "Markdown content with optional heading (e.g. `## Heading`).",
  },
  button: {
    ...objectField(
      "Button",
      buttonFields({ variant: "secondary", size: "lg" }),
    ),
    description: "`{text, href, variant, size}`.",
  },
  style: {
    type: "string",
    default: "band",
    description:
      'Layout style: `"band"` (flat solid dark panel, default), `"split"` (copy left, action right on desktop), or `"inline"` (quiet ruled strip on the section background).',
  },
  align: {
    type: "string",
    description:
      'Alignment override for `"band"`: `"left"` or `"center"`. Omit to follow `config.content_align`.',
  },
};

export const docs = {
  summary:
    "Closing call-to-action in flat band, horizontal split, or quiet inline styles.",
  scss: "src/css/design-system/_cta.scss",
  htmlRoot: '<aside class="cta">',
};

export const example = {
  type: "cta",
  style: "split",
  content:
    "## Read the setup guide\n\nClose a page with one factual next step.",
  button: { text: "How it works", href: "/how-it-works/", size: "lg" },
};
/* jscpd:ignore-end */
