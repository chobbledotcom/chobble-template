/**
 * Theme editor library - parsing and generation of theme CSS.
 *
 * Scopes for local CSS variable overrides: header, nav, article, form, button.
 * The button scope uses a multi-selector (button, .button, input[type="submit"]).
 *
 * Functions:
 * - parseThemeContent(): Parse theme SCSS into { root, scopes, bodyClasses }
 * - generateThemeCss(): Generate SCSS from controls data
 * - parseBorderValue(): Parse "2px solid #000" into components
 * - shouldIncludeScopedVar(): Check if scoped value differs from global
 *
 * Pipeline helpers for theme-editor.js UI:
 * - createFormEl(): Factory for form element selector
 * - isControlEnabled(): Check if checkbox enables the control
 * - controlToVarEntry(): Convert control to [varName, value] and apply to DOM
 * - inputToScopedEntry(): Convert scoped input to entry if differs from global
 * - collectActiveClasses(): Collect active body classes from select element
 */
import {
  compact,
  filter,
  filterMap,
  map,
  pipe,
  split,
} from "#utils/fp/array.js";
import { fromPairs, frozenObject } from "#utils/fp/object.js";
import { parseBodyClasses } from "#utils/theme.js";

/** @typedef {"header" | "nav" | "article" | "form" | "button"} ScopeName */
/** @typedef {Record<string, string>} VarMap */
/** @typedef {Partial<Record<ScopeName, VarMap>>} ScopeVars */
/** @typedef {(id: string) => Element | null} FormElementGetter */
/** @typedef {HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement} FormControl */
/** @typedef {{ width: number, style: string, color: string }} ParsedBorder */
/** @typedef {{ root: VarMap, scopes: ScopeVars, bodyClasses: string[] }} ParsedTheme */

/** @type {readonly ScopeName[]} */
export const SCOPES = ["header", "nav", "article", "form", "button"];

export const SCOPE_SELECTORS = frozenObject({
  header: "header",
  nav: "nav",
  article: "article",
  form: "form",
  button: 'button,\n.button,\ninput[type="submit"]',
});

/**
 * Parse a CSS block content (the part inside { })
 * @param {string} cssText - CSS content inside a block
 * @returns {VarMap} - Map of CSS variable names to values
 */
const parseCssBlock = (cssText) => {
  if (!cssText) return {};
  return pipe(
    split(";"),
    map((line) => line.match(/^\s*(--[a-zA-Z0-9-]+)\s*:\s*(.+?)\s*$/)),
    compact,
    map((match) => [match[1], match[2]]),
    Object.fromEntries,
  )(cssText);
};

/**
 * Parse theme content from a theme.scss string
 * @param {string} themeContent - Full theme SCSS content
 * @returns {ParsedTheme} - { root: {}, scopes: {}, bodyClasses: [] }
 */
export function parseThemeContent(themeContent) {
  if (!themeContent) return { root: {}, scopes: {}, bodyClasses: [] };

  const rootMatch = themeContent.match(/:root\s*\{([^}]*)\}/s);

  return {
    root: rootMatch ? parseCssBlock(rootMatch[1]) : {},
    scopes: fromPairs(
      SCOPES.flatMap(
        /**
         * @param {ScopeName} scope
         * @returns {[ScopeName, VarMap][]}
         */
        (scope) => {
          const pattern =
            scope === "button"
              ? /button\s*,[\s\S]*?input\[type="submit"\]\s*\{([^}]*)\}/
              : new RegExp(`(?:^|[\\s;{}])${scope}\\s*\\{([^}]*)\\}`, "s");
          const match = themeContent.match(pattern);
          return match ? [[scope, parseCssBlock(match[1])]] : [];
        },
      ),
    ),
    bodyClasses: parseBodyClasses(themeContent),
  };
}

/**
 * Parse border value string into components
 * @param {string | undefined} borderValue - e.g. "2px solid #000000"
 * @returns {ParsedBorder | null} - { width, style, color } or null if invalid
 */
export function parseBorderValue(borderValue) {
  if (!borderValue) return null;
  const match = borderValue.match(/(\d+)px\s+(\w+)\s+(.+)/);
  if (match && match.length === 4) {
    return {
      width: Number.parseInt(match[1], 10),
      style: match[2],
      color: match[3],
    };
  }
  return null;
}

/**
 * Generate theme CSS from controls data
 * @param {VarMap} globalVars - Global :root CSS variables { varName: value }
 * @param {ScopeVars} scopeVars - Scoped variables { scope: { varName: value } }
 * @param {string[]} bodyClasses - Array of body class names
 * @returns {string} - Generated theme CSS
 */
export function generateThemeCss(globalVars, scopeVars, bodyClasses) {
  const rootLines = Object.entries(globalVars)
    .map(([varName, value]) => {
      const cssVar = varName.startsWith("--") ? varName : `--${varName}`;
      return `  ${cssVar}: ${value};`;
    })
    .join("\n");
  const scopeBlocks = filterMap(
    /** @param {ScopeName} scope */
    (scope) => {
      const vars = scopeVars[scope];
      return Boolean(vars && Object.keys(vars).length > 0);
    },
    /** @param {ScopeName} scope */
    (scope) => {
      const lines = Object.entries(scopeVars[scope] || {})
        .map(([varName, value]) => `  ${varName}: ${value};`)
        .join("\n");
      return `${SCOPE_SELECTORS[scope]} {\n${lines}\n}`;
    },
  )([...SCOPES]);
  const cssOutput = `${[`:root {\n${rootLines}\n}`, ...scopeBlocks].join("\n\n")}\n`;
  return bodyClasses?.length > 0
    ? `${cssOutput}\n/* body_classes: ${bodyClasses.join(", ")} */`
    : cssOutput;
}

/**
 * Check if a scoped color value should be included
 * Include the value if:
 * - It's not empty
 * - It differs from the global value for the SAME variable
 *
 * This means if header's --color-bg equals global --color-bg, we skip it (no override).
 * But if header's --color-bg is #000000 and global --color-bg is #ffffff, we include it.
 *
 * @param {string} value - The scoped value
 * @param {string} globalValue - The global value for this same variable
 * @returns {boolean}
 */
export function shouldIncludeScopedVar(value, globalValue) {
  if (!value) return false;
  if (value === globalValue) return false;
  return true;
}

/**
 * Create a form element selector for a given form ID
 * @param {string} formId - The form element ID
 * @returns {FormElementGetter} (id) => element or null
 */
export const createFormEl = (formId) => (id) =>
  document.querySelector(`#${formId} #${id}`);

/**
 * Check if a control is enabled (no checkbox or checkbox is checked)
 * @param {FormElementGetter} formEl - Form element selector function
 * @returns {(input: Element) => boolean}
 */
export const isControlEnabled = (formEl) => (input) => {
  const checkbox = formEl(`${input.id}-enabled`);
  return !(checkbox instanceof HTMLInputElement) || checkbox.checked;
};

/**
 * Narrow an element to a form control with a string value.
 * @param {Element | null} el
 * @returns {el is FormControl}
 */
export const isFormControl = (el) =>
  el instanceof HTMLInputElement ||
  el instanceof HTMLSelectElement ||
  el instanceof HTMLTextAreaElement;

/**
 * Convert a form control to a CSS variable entry and apply to document
 * @param {FormControl} el - The form control element
 * @returns {[string, string]} [varName, value] tuple
 */
export const controlToVarEntry = (el) => {
  const value = el.id === "border-radius" ? `${el.value}px` : el.value;
  const varName = `--${el.id}`;
  document.documentElement.style.setProperty(varName, value);
  return [varName, value];
};

/**
 * Get the computed value of a CSS custom property from an input's data-var attribute.
 * @param {CSSStyleDeclaration} docStyle - Computed style of document element
 * @param {HTMLInputElement} input - Input with data-var attribute
 * @returns {string} Trimmed CSS property value
 */
export const getCssVarValue = (docStyle, input) =>
  docStyle.getPropertyValue(input.dataset.var || "").trim();

/**
 * Create a function to convert color input to scoped var entry
 * @param {CSSStyleDeclaration} docStyle - Computed style of document element
 * @returns {(input: HTMLInputElement) => [string, string] | null}
 */
export const inputToScopedEntry = (docStyle) => (input) => {
  const globalValue = getCssVarValue(docStyle, input);
  const varName = input.dataset.var || "";
  return shouldIncludeScopedVar(input.value, globalValue)
    ? [varName, input.value]
    : null;
};

/**
 * Collect active class values from a select element
 * @param {FormElementGetter} formEl - Form element selector function
 * @returns {(el: HTMLSelectElement) => string[]} array of active class names
 */
export const collectActiveClasses = (formEl) => (el) => {
  const enabled = isControlEnabled(formEl)(el);
  return pipe(
    Array.from,
    map((o) => o.value),
    filter((v) => v !== ""),
    map((value) => {
      const isActive = value === el.value && enabled;
      document.body.classList.toggle(value, isActive);
      return isActive ? value : null;
    }),
    compact,
  )(el.querySelectorAll("option"));
};
