/**
 * DOM transform that encrypts mailto: links at build time.
 *
 * Finds all <a href="mailto:..."> elements, stores the encrypted href and
 * innerHTML in attributes, and replaces the visible text with a width-matched
 * placeholder so browser-side decryption in decrypt-text.js does not cause
 * layout shift (CLS).
 */
import getEncryptKey from "#data/encryptKey.js";
import { decodeBase64 } from "#utils/aes-base64.js";
import { encrypt } from "#utils/aes-encrypt.js";

const keyText = getEncryptKey();
const keyBytes = decodeBase64(keyText);

/** @type {Readonly<Record<string, number>>} */
const CHAR_WIDTH_GROUPS = {
  "ilI|!.,:;' ": 0.38,
  "jftr()[]-/": 0.54,
  "cszvxky1?": 0.75,
  abdeghnopqu_: 0.84,
  "023456789": 0.95,
  ABCDEFGHJKLNOPQRSTUVXYZw: 1.04,
  "mMW@%&": 1.3,
};

/**
 * Estimate a string's advance width in CSS `ch` units (relative to "0")
 * for proportional sans-serif fonts.
 * @param {string} text
 * @returns {number}
 */
const estimateWidthCh = (text) => {
  const entries = Object.entries(CHAR_WIDTH_GROUPS);
  /** @param {string} char */
  const charWidth = (char) => {
    const match = entries.find(([chars]) => chars.includes(char));
    return match ? match[1] : 1;
  };
  const total = [...text].reduce((sum, ch) => sum + charWidth(ch), 0);
  return Math.round(total * 10) / 10;
};

/** @typedef {import("#lib/types").HappyDOMDocument} HappyDOMDocument */
/** @typedef {import("#lib/types").HappyDOMElement} HappyDOMElement */
/** @typedef {import("#lib/types").HappyDOMHTMLElement} HappyDOMHTMLElement */

/**
 * Encrypt all mailto: links in a parsed DOM document.
 * @param {HappyDOMDocument} document
 */
const encryptEmails = (document) => {
  /**
   * Narrow a happy-dom Element to one with inline style support without a
   * cross-realm instanceof check.
   * @param {HappyDOMElement} el
   * @returns {el is HappyDOMHTMLElement}
   */
  const isHtmlElement = (el) => "style" in el;

  for (const link of document.querySelectorAll('a[href^="mailto:"]')) {
    const plainText = link.textContent.trim();
    const href = link.getAttribute("href");
    const encryptedHtml = encrypt(link.innerHTML, keyBytes);
    link.setAttribute(
      "href",
      `#${encrypt(href === null ? "" : href, keyBytes)}`,
    );
    link.setAttribute("data-decrypt-link", encryptedHtml);
    if (plainText && isHtmlElement(link)) {
      link.style.setProperty(
        "--decrypt-width",
        `${estimateWidthCh(plainText)}ch`,
      );
    }
    const label = document.createElement("span");
    label.className = "sr-only";
    label.textContent = "Contact address";
    link.replaceChildren(label, "\u00a0");
  }
};

/**
 * Check if HTML content contains mailto: links that need encryption.
 * @param {string} content
 * @returns {boolean}
 */
const hasMailtoLinks = (content) => content.includes("mailto:");

export { encryptEmails, estimateWidthCh, hasMailtoLinks };
