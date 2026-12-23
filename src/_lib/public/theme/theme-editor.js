/**
 * Theme editor - live CSS variable editor with scoped styling support.
 *
 * Provides interactive controls for customizing theme colors, borders, and body
 * classes. Changes are applied immediately to the DOM for live preview and
 * exported as SCSS for download.
 *
 * Architecture:
 * - Global controls: Edit :root CSS variables applied to document.documentElement
 * - Scoped controls: Override variables for specific elements (header, nav, etc.)
 * - Cascading: When global values change, scoped inputs "following" the old value update
 * - Body classes: Toggle CSS classes on document.body via select controls
 *
 * DOM selectors for scoped variables:
 * - header: "header"
 * - nav: "nav"
 * - article: "article"
 * - form: "form"
 * - button: "button, .button, input[type='submit']"
 *
 * CSS variables cleared when applying scoped styles:
 * --color-bg, --color-text, --color-link, --color-link-hover, --border
 */
import {
  collectActiveClasses,
  controlToVarEntry,
  createFormEl,
  generateThemeCss,
  getCssVarValue,
  inputToScopedEntry,
  isControlEnabled,
  isFormControl,
  parseBorderValue,
  parseThemeContent,
  SCOPE_SELECTORS,
  SCOPES,
  shouldIncludeScopedVar,
} from "#public/theme/theme-editor-lib.js";
import { onReady } from "#public/utils/on-ready.js";
import { compact, filter, flatMap, map, pipe } from "#utils/fp/array.js";
import { frozenObject } from "#utils/fp/object.js";

/** @typedef {import("#public/theme/theme-editor-lib.js").FormControl} FormControl */
/** @typedef {import("#public/theme/theme-editor-lib.js").ParsedBorder} ParsedBorder */
/** @typedef {import("#public/theme/theme-editor-lib.js").ScopeName} ScopeName */
/** @typedef {import("#public/theme/theme-editor-lib.js").ScopeVars} ScopeVars */
/** @typedef {import("#public/theme/theme-editor-lib.js").VarMap} VarMap */

const ELEMENT_IDS = frozenObject({
  form: "theme-editor-form",
  output: "theme-output",
  download: "download-theme",
});

const SCOPED_VARS_TO_CLEAR = [
  "--color-bg",
  "--color-text",
  "--color-link",
  "--color-link-hover",
  "--border",
];

const formEl = createFormEl(ELEMENT_IDS.form);

/** @param {(outputEl: FormControl) => void} fn */
const withOutput = (fn) => {
  const el = document.getElementById(ELEMENT_IDS.output);
  if (isFormControl(el)) fn(el);
};

/**
 * @param {Element | null} widthInput
 * @param {Element | null} styleSelect
 * @param {Element | null} colorInput
 */
const asBorderInputs = (widthInput, styleSelect, colorInput) =>
  widthInput instanceof HTMLInputElement &&
  styleSelect instanceof HTMLSelectElement &&
  colorInput instanceof HTMLInputElement
    ? { widthInput, styleSelect, colorInput }
    : null;

/**
 * @param {{ widthInput: HTMLInputElement, styleSelect: HTMLSelectElement, colorInput: HTMLInputElement }} inputs
 */
const formatBorderValue = (inputs) =>
  `${inputs.widthInput.value}px ${inputs.styleSelect.value} ${inputs.colorInput.value}`;

const ThemeEditor = {
  initialized: false,

  /**
   * Apply parsed border values to border control inputs
   * @param {ParsedBorder | null} parsed - Parsed border object with width, style, color
   * @param {Element | null} widthInput - Width number input
   * @param {Element | null} styleSelect - Style select element
   * @param {Element | null} colorInput - Color picker input
   */
  applyBorderToInputs(parsed, widthInput, styleSelect, colorInput) {
    const inputs = asBorderInputs(widthInput, styleSelect, colorInput);
    if (!parsed || !inputs) return;
    inputs.widthInput.value = String(parsed.width);
    inputs.styleSelect.value = parsed.style;
    if (parsed.color.startsWith("#")) inputs.colorInput.value = parsed.color;
  },

  /**
   * Get the value for a CSS variable from rootVars or computed style
   * @param {string} varName - CSS variable name (e.g., "--color-bg")
   * @param {VarMap} rootVars - Object of parsed root variables
   * @param {{ type?: string, fallback?: string }} [options] - Options object
   * @returns {string|number} The value for the control
   */
  getControlValue(varName, rootVars, options = {}) {
    /** @param {string} val */
    const parseValue = (val) =>
      options.type === "number" ? Number.parseFloat(val) || 0 : val;
    if (rootVars[varName]) return parseValue(rootVars[varName]);
    const computed = getComputedStyle(document.documentElement)
      .getPropertyValue(varName)
      .trim();
    return computed
      ? parseValue(computed)
      : options.fallback || (options.type === "number" ? 0 : "");
  },

  init() {
    if (!document.getElementById(ELEMENT_IDS.form)) return;
    if (!document.getElementById(ELEMENT_IDS.output)) return;
    if (this.initialized) return;
    this.initialized = true;

    this.initTabNavigation();
    this.initControlsFromTheme();
    this.setupEventListeners();
  },

  /** @param {string} selector */
  formQuery(selector) {
    return document.querySelectorAll(`#${ELEMENT_IDS.form} ${selector}`);
  },

  initTabNavigation() {
    /** @param {Element} tabLink */
    const activateTab = (tabLink) => {
      for (const link of document.querySelectorAll(".tab-link")) {
        link.classList.remove("active");
      }
      for (const content of document.querySelectorAll(".tab-content")) {
        content.classList.remove("active");
      }
      tabLink.classList.add("active");
      if (tabLink instanceof HTMLElement && tabLink.dataset.tab) {
        document
          .getElementById(`${tabLink.dataset.tab}-tab`)
          ?.classList.add("active");
      }
    };
    for (const tabLink of document.querySelectorAll(".tab-link")) {
      tabLink.addEventListener("click", (e) => {
        e.preventDefault();
        activateTab(tabLink);
      });
    }
  },

  initControlsFromTheme() {
    withOutput((outputEl) => {
      const parsed = parseThemeContent(outputEl.value);

      this.initGlobalControls(parsed.root);
      this.initAllScopedControls(parsed.scopes);
      this.applyScopes(parsed.scopes);

      for (const cssClass of parsed.bodyClasses) {
        document.body.classList.add(cssClass);
      }

      this.initSelectClassControls();
      this.initCheckboxControls(parsed.root);
    });
  },

  /**
   * @param {string} selector
   * @param {VarMap} rootVars
   * @param {{ type?: string, fallback?: string, skipBorder?: boolean }} [options]
   */
  initControlInputs(selector, rootVars, options = {}) {
    const updateHandler = () => this.updateThemeFromControls();
    for (const input of this.formQuery(selector)) {
      if (!isFormControl(input)) continue;
      if (options.skipBorder && input.id.includes("border")) continue;
      input.value = String(
        this.getControlValue(input.dataset.var || "", rootVars, options),
      );
      input.addEventListener("input", updateHandler);
    }
  },

  /** @param {VarMap} rootVars */
  initGlobalControls(rootVars) {
    for (const [varName, value] of Object.entries(rootVars)) {
      document.documentElement.style.setProperty(varName, value);
    }
    this.initControlInputs(
      'input[type="color"][data-var]:not([data-scope])',
      rootVars,
      { fallback: "#000000" },
    );
    this.initControlInputs(
      'input[type="text"][data-var]:not([data-scope])',
      rootVars,
      { skipBorder: true },
    );
    this.initControlInputs("select[data-var]:not([data-scope])", rootVars);
    this.initControlInputs(
      'input[type="number"][data-var]:not([data-scope])',
      rootVars,
      { type: "number" },
    );
    this.initBorderControl("", rootVars["--border"]);
  },

  /** @param {Element} input */
  bindThemeUpdate(input) {
    input.addEventListener("input", () => this.updateThemeFromControls());
  },

  /**
   * @param {HTMLInputElement} input
   * @param {VarMap} scopeVars
   * @param {CSSStyleDeclaration} docStyle
   */
  initScopedColorInput(input, scopeVars, docStyle) {
    const varName = input.dataset.var || "";
    if (scopeVars[varName]) {
      input.value = scopeVars[varName];
    } else {
      const globalValue = getCssVarValue(docStyle, input);
      if (globalValue?.startsWith("#")) input.value = globalValue;
    }
    this.bindThemeUpdate(input);
  },

  /**
   * @param {ScopeName} scope
   * @param {VarMap} scopeVars
   */
  initScopedControls(scope, scopeVars) {
    const docStyle = getComputedStyle(document.documentElement);
    const selector = `input[type="color"][data-var][data-scope="${scope}"]`;
    for (const input of this.formQuery(selector)) {
      if (input instanceof HTMLInputElement) {
        this.initScopedColorInput(input, scopeVars, docStyle);
      }
    }
    this.initBorderControl(scope, scopeVars["--border"]);
  },

  /** @param {ScopeVars} parsedScopes */
  initAllScopedControls(parsedScopes) {
    for (const scope of SCOPES) {
      this.initScopedControls(scope, parsedScopes[scope] || {});
    }
  },

  /**
   * Initialize border controls for global or scoped borders
   * @param {string} scope - Empty string for global, or scope name (e.g., "header")
   * @param {string | undefined} borderValue - The border value from the theme
   */
  initBorderControl(scope, borderValue) {
    const idPrefix = scope ? `${scope}-` : "";
    const isGlobal = !scope;

    const inputs = asBorderInputs(
      formEl(`${idPrefix}border-width`),
      formEl(`${idPrefix}border-style`),
      formEl(`${idPrefix}border-color`),
    );
    const outputInput = formEl(`${idPrefix}border`);

    if (!inputs) return;

    const parsed =
      parseBorderValue(borderValue) ||
      parseBorderValue(
        getComputedStyle(document.documentElement)
          .getPropertyValue("--border")
          .trim(),
      );

    this.applyBorderToInputs(
      parsed,
      inputs.widthInput,
      inputs.styleSelect,
      inputs.colorInput,
    );

    if (isFormControl(outputInput)) {
      outputInput.value = formatBorderValue(inputs);
    }

    const updateBorder = () => {
      const borderVal = formatBorderValue(inputs);
      if (isFormControl(outputInput)) outputInput.value = borderVal;
      if (isGlobal) {
        document.documentElement.style.setProperty("--border", borderVal);
      }
      this.updateThemeFromControls();
    };

    inputs.widthInput.addEventListener("input", updateBorder);
    inputs.styleSelect.addEventListener("change", updateBorder);
    inputs.colorInput.addEventListener("input", updateBorder);
  },

  initSelectClassControls() {
    const selects = [...this.formQuery("select[data-class]")].filter(
      (el) => el instanceof HTMLSelectElement,
    );
    for (const input of selects) {
      for (const o of input.querySelectorAll("option")) {
        if (document.body.classList.contains(o.value)) input.value = o.value;
      }
      this.bindThemeUpdate(input);
    }
  },

  /** @param {VarMap} rootVars */
  initCheckboxControls(rootVars) {
    /** @param {HTMLInputElement} checkbox */
    const initCheckbox = (checkbox) => {
      if (!checkbox.dataset.target) return;
      const targetIds = checkbox.dataset.target.split(",");
      const id = checkbox.id.replace(/-enabled$/, "");
      const hasRootVar = rootVars[`--${id}`] !== undefined;
      const hasActiveClass = Array.from(
        formEl(`${id}[data-class]`)?.querySelectorAll("option") || [],
      ).some(
        (opt) =>
          opt.value !== "" && document.body.classList.contains(opt.value),
      );
      const isEnabled = hasRootVar || hasActiveClass;

      checkbox.checked = isEnabled;
      for (const tid of targetIds) this.toggleCheckbox(tid, isEnabled);

      checkbox.addEventListener("change", () => {
        for (const tid of targetIds) this.toggleCheckbox(tid, checkbox.checked);
        this.updateThemeFromControls();
      });
    };
    const checkboxes = [
      ...document.querySelectorAll('input[type="checkbox"][data-target]'),
    ].filter((el) => el instanceof HTMLInputElement);
    for (const checkbox of checkboxes) initCheckbox(checkbox);
  },

  /**
   * @param {string} id
   * @param {boolean} checked
   */
  toggleCheckbox(id, checked) {
    const target = formEl(id);
    if (!isFormControl(target)) return;
    if (checked) {
      target.disabled = false;
      target.style.removeProperty("display");
    } else {
      target.disabled = true;
      target.style.display = "none";
      document.documentElement.style.removeProperty(`--${id}`);
    }
  },

  setupEventListeners() {
    document
      .getElementById(ELEMENT_IDS.download)
      ?.addEventListener("click", () => this.downloadTheme());
    document
      .getElementById(ELEMENT_IDS.output)
      ?.addEventListener("input", () => this.initControlsFromTheme());
  },

  /**
   * Apply scoped CSS variables to DOM elements for live preview
   * @param {ScopeVars} scopeVars
   */
  applyScopes(scopeVars) {
    /**
     * @param {Element} el
     * @param {VarMap} vars
     */
    const applyScopeToElement = (el, vars) => {
      if (!(el instanceof HTMLElement)) return;
      for (const varName of SCOPED_VARS_TO_CLEAR) {
        el.style.removeProperty(varName);
      }
      for (const [varName, value] of Object.entries(vars)) {
        el.style.setProperty(varName, value);
      }
    };

    for (const scope of SCOPES) {
      const selector = SCOPE_SELECTORS[scope];
      const elements = document.querySelectorAll(selector);
      const vars = scopeVars[scope] || {};

      for (const el of elements) {
        applyScopeToElement(el, vars);
      }
    }
  },

  updateThemeFromControls() {
    withOutput((outputEl) => {
      const oldGlobalVars = parseThemeContent(outputEl.value).root;

      const globalVars = pipe(
        filter(isControlEnabled(formEl)),
        map(controlToVarEntry),
        Object.fromEntries,
      )(
        [...this.formQuery("[data-var]:not([data-scope])")].filter(
          isFormControl,
        ),
      );

      this.cascadeChanges(oldGlobalVars, globalVars);

      /** @returns {[ScopeName, VarMap][]} */
      const collectScopeEntries = () =>
        SCOPES.flatMap((scope) => {
          const vars = this.collectScopeVars(scope);
          return Object.keys(vars).length > 0 ? [[scope, vars]] : [];
        });
      const scopeVars = Object.fromEntries(collectScopeEntries());

      this.applyScopes(scopeVars);

      const bodyClasses = pipe(flatMap(collectActiveClasses(formEl)))(
        [...this.formQuery("[data-class]")].filter(
          (el) => el instanceof HTMLSelectElement,
        ),
      );

      outputEl.value = generateThemeCss(globalVars, scopeVars, bodyClasses);
    });
  },

  /**
   * @param {ScopeName} scope
   * @param {VarMap} oldGlobalVars
   * @param {VarMap} newGlobalVars
   */
  cascadeColorInputs(scope, oldGlobalVars, newGlobalVars) {
    for (const input of this.formQuery(
      `input[type="color"][data-var][data-scope="${scope}"]`,
    )) {
      if (!(input instanceof HTMLInputElement)) continue;
      const varName = input.dataset.var || "";
      const oldGlobal = oldGlobalVars[varName];
      const newGlobal = newGlobalVars[varName];
      if (oldGlobal && newGlobal && input.value === oldGlobal) {
        input.value = newGlobal;
      }
    }
  },

  /**
   * @param {ScopeName} scope
   * @param {VarMap} oldGlobalVars
   * @param {VarMap} newGlobalVars
   */
  cascadeBorderInputs(scope, oldGlobalVars, newGlobalVars) {
    const borderOutput = formEl(`${scope}-border`);
    if (!isFormControl(borderOutput)) return;

    const oldGlobalBorder = oldGlobalVars["--border"];
    const newGlobalBorder = newGlobalVars["--border"];
    if (!oldGlobalBorder || !newGlobalBorder) return;
    if (borderOutput.value !== oldGlobalBorder) return;

    const widthInput = formEl(`${scope}-border-width`);
    const styleSelect = formEl(`${scope}-border-style`);
    const colorInput = formEl(`${scope}-border-color`);
    const parsed = parseBorderValue(newGlobalBorder);
    this.applyBorderToInputs(parsed, widthInput, styleSelect, colorInput);
    borderOutput.value = newGlobalBorder;
  },

  /**
   * Cascade global value changes to scoped inputs that were "following" the old global value.
   * This prevents unchanged scoped inputs from appearing as overrides when global changes.
   * @param {VarMap} oldGlobalVars
   * @param {VarMap} newGlobalVars
   */
  cascadeChanges(oldGlobalVars, newGlobalVars) {
    for (const scope of SCOPES) {
      this.cascadeColorInputs(scope, oldGlobalVars, newGlobalVars);
      this.cascadeBorderInputs(scope, oldGlobalVars, newGlobalVars);
    }
  },

  /**
   * @param {ScopeName} scope
   * @returns {VarMap}
   */
  collectScopeVars(scope) {
    const docStyle = getComputedStyle(document.documentElement);

    const colorVars = pipe(
      map(inputToScopedEntry(docStyle)),
      compact,
      Object.fromEntries,
    )(
      [
        ...this.formQuery(
          `input[type="color"][data-var][data-scope="${scope}"]`,
        ),
      ].filter((el) => el instanceof HTMLInputElement),
    );

    const borderOutput = formEl(`${scope}-border`);
    const globalBorder = docStyle.getPropertyValue("--border").trim();
    const borderVar =
      isFormControl(borderOutput) &&
      borderOutput.value &&
      shouldIncludeScopedVar(borderOutput.value, globalBorder)
        ? { "--border": borderOutput.value }
        : {};

    return { ...colorVars, ...borderVar };
  },

  downloadTheme() {
    withOutput((outputEl) => {
      const blob = new Blob([outputEl.value], { type: "text/css" });
      const url = URL.createObjectURL(blob);

      const a = document.createElement("a");
      a.href = url;
      a.download = "theme.scss";
      document.body.appendChild(a);
      a.click();

      setTimeout(() => {
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
      }, 100);
    });
  },
};

onReady(() => ThemeEditor.init.call(ThemeEditor));
