/* jscpd:ignore-start -- block schema declaration data */
import { md, str } from "#utils/block-schema/shared.js";

export const type = "pull-quote";

export const containerWidth = "narrow";

export const fields = {
  quote: {
    ...md("Quote"),
    required: true,
    description: "Quoted text, rendered as markdown.",
  },
  attribution: {
    ...str("Attribution"),
    description: "Name of the person or organisation being quoted.",
  },
  role: {
    ...str("Role or Source"),
    description: "Optional role, organisation, or publication context.",
  },
  source_url: {
    ...str("Source URL"),
    description: "Optional URL linking the attribution to the original source.",
  },
};

export const docs = {
  summary:
    "Standalone attributed quotation without wrapping it in a reviews card grid.",
  scss: "src/css/design-system/_pull-quote.scss",
  htmlRoot: '<figure class="pull-quote">',
};

export const example = {
  type: "pull-quote",
  quote:
    "Moving the handbook to plain HTML pages cut build times to a few seconds and let the whole team edit copy in pull requests.",
  attribution: "Alex Rivera",
  role: "Operations lead, Northside Co-op",
};
/* jscpd:ignore-end */
