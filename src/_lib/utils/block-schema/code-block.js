/* jscpd:ignore-start -- block schema declaration data */
import { INTRO_CONTENT_FIELD, str } from "#utils/block-schema/shared.js";

export const type = "code-block";

export const fields = {
  intro_content: INTRO_CONTENT_FIELD,
  filename: {
    ...str("Filename"),
    required: true,
    description: "Displayed in the header bar.",
  },
  code: {
    ...str("Code"),
    required: true,
    description: "Code content. Rendered in `<pre><code>`.",
  },
  language: {
    ...str("Language"),
    description:
      "Displayed in the header bar and sets `data-language` on `<code>`.",
  },
};

export const docs = {
  summary: "Code display with a minimal filename and language bar.",
  scss: "src/css/design-system/_code-block.scss",
  htmlRoot: '<div class="code-block">',
};

export const example = {
  type: "code-block",
  intro_content: "## Commands to get started",
  filename: "quick-start.sh",
  language: "bash",
  code: "npm install\nnpm run serve",
};
/* jscpd:ignore-end */
