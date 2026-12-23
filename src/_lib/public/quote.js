// The visitor's quote: add-to-quote buttons, the header's count, and the
// quote-form block. Loaded by every page of a site with products.
import {
  addItem,
  forgetCart,
  getCart,
  setQuantity,
} from "#public/quote/cart.js";
import { hireDays, linePrice, quoteTotal } from "#public/quote/pricing.js";
import { onReady } from "#public/utils/on-ready.js";
import { formatPrice } from "#utils/format-price.js";

/** @typedef {import("#public/quote/cart.js").CartItem} CartItem */

/**
 * Add the chosen option of a product to the quote when its add-to-quote
 * form is sent, then reveal the link to the quote.
 * @param {HTMLFormElement} form
 * @returns {(event: Event) => void}
 */
const addToQuote = (form) => (event) => {
  event.preventDefault();
  const product = JSON.parse(form.dataset.quoteItem || "");
  const select = form.querySelector("select");
  const option = product.options[select ? Number(select.value) : 0];
  addItem({
    name: option.name,
    unit_price: option.unit_price,
    hire_prices: product.hire_prices,
    ...(product.max_quantity !== undefined && {
      max_quantity: product.max_quantity,
    }),
  });
  const added = form.querySelector(".add-to-quote-added");
  if (added instanceof HTMLElement) added.hidden = false;
};

/** Wire up the add-to-quote buttons, the header count, and quote forms. */
export const initQuote = () => {
  const blocks = [...document.querySelectorAll(".quote-form-block")].filter(
    (block) => block instanceof HTMLElement,
  );
  /**
   * @param {Element | null} el
   * @param {boolean} hidden
   */
  const setHidden = (el, hidden) => {
    if (el instanceof HTMLElement) el.hidden = hidden;
  };
  /**
   * @param {Element | null} el
   * @param {string} text
   */
  const setText = (el, text) => {
    if (el) el.textContent = text;
  };
  /**
   * Show the quote in a quote-form block: its rows and estimated total, and
   * the same in the form's hidden fields, priced for the dates in the form.
   * An empty quote hides the form and shows the empty message.
   * @param {HTMLElement} block
   */
  const renderQuote = (block) => {
    const items = getCart();
    const form = block.querySelector("form");
    /** @param {string} name */
    const date = (name) => {
      const input = form?.querySelector(`input[name="${name}"]`);
      return input instanceof HTMLInputElement ? input.value : undefined;
    };
    const days = hireDays(date("start_date"), date("end_date"));
    /** @param {number | null} amount */
    const price = (amount) =>
      amount === null
        ? "TBC"
        : formatPrice(amount, block.dataset.currency || "");
    const linePrices = items.map((item) => price(linePrice(days)(item)));
    /**
     * @param {HTMLElement} clone
     * @param {CartItem} item
     */
    const bindQuantity = (clone, item) => {
      const quantity = clone.querySelector("input");
      if (!quantity) return;
      quantity.value = String(item.quantity);
      if (item.max_quantity !== undefined) {
        quantity.max = String(item.max_quantity);
      }
      quantity.addEventListener("change", () =>
        setQuantity(item.name, Number(quantity.value)),
      );
    };
    /**
     * A row cloned from the block's template, whose quantity box and remove
     * button change the quote.
     * @param {CartItem} item
     * @param {number} index
     */
    const row = (item, index) => {
      const template = block.querySelector("template");
      const li = template?.content.firstElementChild;
      const clone = li?.cloneNode(true);
      if (!(clone instanceof HTMLElement)) return document.createElement("li");
      setText(clone.querySelector(".quote-item-name"), item.name);
      setText(clone.querySelector(".quote-item-price"), linePrices[index]);
      bindQuantity(clone, item);
      clone
        .querySelector("button")
        ?.addEventListener("click", () => setQuantity(item.name, 0));
      return clone;
    };
    block.querySelector(".quote-items")?.replaceChildren(...items.map(row));
    const total = price(quoteTotal(items, days));
    setText(block.querySelector(".quote-total"), total);
    setHidden(block.querySelector(".quote-total-row"), items.length === 0);
    setHidden(block.querySelector(".quote-empty"), items.length > 0);
    if (!form) return;
    form.hidden = items.length === 0;
    /**
     * @param {string} name
     * @param {string} value
     */
    const setField = (name, value) => {
      const field = form.elements.namedItem(name);
      if (field instanceof HTMLInputElement) field.value = value;
    };
    setField(
      "cart_items",
      items
        .map((item, i) => `${item.quantity} x ${item.name}: ${linePrices[i]}`)
        .join("\n"),
    );
    setField("estimated_total", total);
    setField("hire_days", days === null ? "" : `${days}`);
  };
  const render = () => {
    const count = getCart().reduce((sum, item) => sum + item.quantity, 0);
    for (const link of document.querySelectorAll(".quote-link")) {
      setHidden(link, count === 0);
      setText(link.querySelector(".quote-count"), String(count));
    }
    for (const block of blocks) renderQuote(block);
  };
  /**
   * Keep the end date from coming before the start, and both from the
   * past, and re-price the quote when either changes.
   * @param {HTMLFormElement} form
   */
  const watchDates = (form) => {
    const today = new Date().toISOString().slice(0, 10);
    /** @param {Element | null} input */
    const bindDate = (input) => {
      if (!(input instanceof HTMLInputElement)) return null;
      input.min = today;
      input.addEventListener("change", render);
      return input;
    };
    const start = bindDate(form.querySelector('input[name="start_date"]'));
    const end = bindDate(form.querySelector('input[name="end_date"]'));
    if (start && end) {
      start.addEventListener("change", () => {
        end.min = start.value === "" ? today : start.value;
      });
    }
  };
  for (const form of document.querySelectorAll("form.add-to-quote")) {
    if (form instanceof HTMLFormElement) {
      form.addEventListener("submit", addToQuote(form));
    }
  }
  document.addEventListener("quote-cart-change", render);
  for (const form of blocks.map((block) => block.querySelector("form"))) {
    if (!form) continue;
    watchDates(form);
    form.addEventListener("submit", forgetCart);
  }
  render();
};

onReady(initQuote);
