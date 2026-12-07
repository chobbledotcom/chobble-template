/* jscpd:ignore-start -- block schema declaration data */
import { HERO_CONTENT_FIELDS, img, str } from "#utils/block-schema/shared.js";

export const type = "hero";

export const columnSafe = false;

export const containerWidth = "full";

export const fields = {
  ...HERO_CONTENT_FIELDS,
  content: {
    ...HERO_CONTENT_FIELDS.content,
    required: true,
    description:
      "Markdown content rendered in `.prose`. Start with a `# Heading`; paragraphs get `body-lg` size and muted color.",
  },
  layout: {
    type: "string",
    default: "default",
    description:
      'Hero layout: `"default"` (generous full-width opening), `"compact"` (tighter inner-page header with subtle tinted band), or `"split"` (copy beside `image` on desktop).',
  },
  align: {
    type: "string",
    description:
      'Alignment override: `"left"` or `"center"`. Omit to follow `config.content_align`.',
  },
  image: {
    ...img("Hero Image"),
    description:
      'Optional image rendered beside the copy when `layout: "split"`.',
  },
  image_alt: {
    ...str("Hero Image Alt Text"),
    default: "",
    description: "Alt text for the split hero image.",
  },
  class: {
    ...str("CSS Class"),
    description: "Extra CSS classes on the `<header>`.",
  },
};

export const docs = {
  summary:
    "Full-width page header with markdown content, action buttons, and default, compact, or split media layouts.",
  scss: "src/css/design-system/_hero.scss",
  htmlRoot: '<header class="hero">',
};

export const example = {
  type: "hero",
  content:
    "# A full-width opening banner\n\nStart landing pages with a clear heading, one sentence of context, and the primary action.",
  buttons: [
    {
      text: "Primary action",
      href: "/how-it-works/",
      variant: "primary",
      size: "lg",
    },
    { text: "Secondary", href: "/blocks/", variant: "secondary", size: "lg" },
  ],
};
/* jscpd:ignore-end */
