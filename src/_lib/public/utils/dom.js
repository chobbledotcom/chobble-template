/**
 * Create an element with a class name in one step, so components that build
 * DOM cards don't each repeat the createElement + className pair.
 * @template {keyof HTMLElementTagNameMap} K
 * @param {K} tag
 * @param {string} className
 * @returns {HTMLElementTagNameMap[K]}
 */
export const createElement = (tag, className) => {
  const element = document.createElement(tag);
  element.className = className;
  return element;
};

/**
 * Return the closest matching HTMLElement ancestor of an event target, or null.
 * @param {Event} event
 * @param {string} selector
 * @returns {HTMLElement | null}
 */
export const closestHtml = (event, selector) => {
  if (!(event.target instanceof Element)) return null;
  const match = event.target.closest(selector);
  return match instanceof HTMLElement ? match : null;
};
