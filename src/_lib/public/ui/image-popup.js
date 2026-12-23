// Fullscreen image gallery popup.
//
// The static <dialog> skeleton lives in src/_includes/image-popup.html and is
// populated here with slides and thumbnails cloned from a gallery's hidden
// full-size images (see src/_lib/public/ui/gallery.js for the triggers).
//
// Slides sit in a horizontal scroll-snap track, so touch swiping, arrow keys,
// the quarter-width hover buttons, and thumbnail clicks all drive the same
// scroll position; a scroll listener keeps the index in sync. State lives in
// the dialog's dataset (data-index). Handler identities are created once at
// module level so rebind can dedupe them across repeated initialisation;
// handlers read their target from event.currentTarget.
import { closestHtml, createElement } from "#public/utils/dom.js";

/* jscpd:ignore-start -- declaration data: popup selector constants */
const TRACK = "[data-popup-track]";
const THUMBS = "[data-popup-thumbs]";
const STATUS = "[data-popup-status]";
const NAV = "[data-nav]";
const CLOSE = "[data-popup-close]";
const THUMB = "[data-popup-thumb]";
/* jscpd:ignore-end */

const SLIDE_SIZES = "100vw";
const THUMB_SIZES = "auto, 96px";

/** @type {HTMLElement | null} */
let returnFocusTo = null;

/**
 * @param {number} index
 * @param {number} total
 */
const clampIndex = (index, total) =>
  Math.min(Math.max(index, 0), Math.max(total - 1, 0));

const getDialog = () => {
  const el = document.getElementById("image-popup");
  return el instanceof HTMLDialogElement ? el : null;
};
/**
 * @param {HTMLDialogElement} dialog
 * @param {string} selector
 * @param {string} name
 */
const requireElement = (dialog, selector, name) => {
  const el = dialog.querySelector(selector);
  if (!(el instanceof HTMLElement)) throw new Error(`Missing popup ${name}`);
  return el;
};
/** @param {HTMLDialogElement} dialog */
const getTrack = (dialog) => requireElement(dialog, TRACK, "track");
/** @param {HTMLDialogElement} dialog */
const getThumbs = (dialog) => requireElement(dialog, THUMBS, "thumbs");
/** @param {HTMLDialogElement} dialog */
const getSlides = (dialog) => [...getTrack(dialog).children];

/** @param {HTMLDialogElement} dialog */
const getCurrentIndex = (dialog) =>
  Number.parseInt(dialog.dataset.index || "", 10);

/**
 * @param {ParentNode} root
 * @param {string} sizes
 */
const setImageSizes = (root, sizes) => {
  for (const el of root.querySelectorAll("[srcset][sizes]")) {
    el.setAttribute("sizes", sizes);
  }
};

/** @param {Element | undefined} slide */
const eagerLoadSlide = (slide) => {
  const img = slide?.querySelector('img[loading="lazy"]');
  if (!img || !slide) return;
  setImageSizes(slide, SLIDE_SIZES);
  if (!img.hasAttribute("srcset")) img.removeAttribute("sizes");
  img.setAttribute("loading", "eager");
};

/**
 * @param {HTMLDialogElement} dialog
 * @param {number} index
 */
const setCurrentIndex = (dialog, index) => {
  /**
   * @param {ParentNode} root
   * @param {string} selector
   */
  const queryHtmlAll = (root, selector) =>
    [...root.querySelectorAll(selector)].filter(
      (el) => el instanceof HTMLElement,
    );

  /**
   * @param {HTMLDialogElement} dialog
   * @param {number} index
   */
  const updateThumbs = (dialog, index) => {
    /**
     * @param {HTMLElement} thumbs
     * @param {HTMLElement} thumb
     */
    const centerThumb = (thumbs, thumb) => {
      thumbs.scrollTo({
        left: thumb.offsetLeft - (thumbs.clientWidth - thumb.offsetWidth) / 2,
      });
    };

    const thumbs = getThumbs(dialog);
    for (const thumb of queryHtmlAll(thumbs, THUMB)) {
      const isCurrent =
        Number.parseInt(thumb.dataset.index || "", 10) === index;
      if (isCurrent) {
        thumb.setAttribute("aria-current", "true");
        centerThumb(thumbs, thumb);
      } else {
        thumb.removeAttribute("aria-current");
      }
    }
  };

  /**
   * @param {HTMLDialogElement} dialog
   * @param {number} index
   * @param {number} total
   */
  const updateNav = (dialog, index, total) => {
    for (const nav of queryHtmlAll(dialog, NAV)) {
      const atEnd =
        nav.dataset.nav === "prev" ? index <= 0 : index >= total - 1;
      nav.setAttribute("aria-disabled", String(atEnd));
    }
  };

  const slides = getSlides(dialog);
  dialog.dataset.index = String(index);
  const status = dialog.querySelector(STATUS);
  if (status) status.textContent = `Image ${index + 1} of ${slides.length}`;
  updateNav(dialog, index, slides.length);
  updateThumbs(dialog, index);

  // Eager-load the current slide and its neighbours so navigation feels instant.
  eagerLoadSlide(slides[index - 1]);
  eagerLoadSlide(slides[index]);
  eagerLoadSlide(slides[index + 1]);
};

// "auto" defers to the track's CSS scroll-behavior (instant under reduced motion).
/**
 * @param {HTMLDialogElement} dialog
 * @param {number} index
 * @param {ScrollBehavior} [behavior]
 */
const scrollToSlide = (dialog, index, behavior = "auto") => {
  const track = getTrack(dialog);
  track.scrollTo({ left: index * track.clientWidth, behavior });
};

/**
 * @param {HTMLDialogElement} dialog
 * @param {number} index
 */
const goTo = (dialog, index) => {
  const clamped = clampIndex(index, getSlides(dialog).length);
  setCurrentIndex(dialog, clamped);
  scrollToSlide(dialog, clamped);
};

/**
 * @param {HTMLDialogElement} dialog
 * @param {number} direction
 */
const navigate = (dialog, direction) =>
  goTo(dialog, getCurrentIndex(dialog) + direction);

/**
 * @param {{ wrappers: Element[], startIndex: number, trigger: HTMLElement | null }} options
 */
export const openImagePopup = ({ wrappers, startIndex, trigger }) => {
  /**
   * @param {HTMLDialogElement} dialog
   * @param {Element[]} wrappers
   */
  const populate = (dialog, wrappers) => {
    // The contain-fitted LQIP background peeks out past the loaded image as a halo.
    /** @param {HTMLElement} clone */
    const clearLqipOnLoad = (clone) => {
      const img = clone.querySelector("img");
      if (!img) return;
      const clear = () => clone.style.setProperty("background-image", "none");
      if (img.complete) clear();
      else img.addEventListener("load", clear, { once: true });
    };

    /** @param {Element} wrapper */
    const buildSlide = (wrapper) => {
      const slide = createElement("div", "popup-slide");
      const clone = wrapper.cloneNode(true);
      if (clone instanceof HTMLElement) {
        clearLqipOnLoad(clone);
        slide.appendChild(clone);
      }
      return slide;
    };

    /**
     * @param {Element} wrapper
     * @param {number} index
     * @param {number} total
     */
    const buildThumb = (wrapper, index, total) => {
      const li = createElement("li", "");
      const button = createElement("button", "popup-thumb");
      button.type = "button";
      button.dataset.popupThumb = "";
      button.dataset.index = String(index);
      const alt = wrapper.querySelector("img")?.alt;
      const position = `Show image ${index + 1} of ${total}`;
      button.setAttribute("aria-label", alt ? `${position}: ${alt}` : position);
      const clone = wrapper.cloneNode(true);
      if (clone instanceof Element) {
        setImageSizes(clone, THUMB_SIZES);
        button.appendChild(clone);
      }
      li.appendChild(button);
      return li;
    };

    const hasMultiple = wrappers.length > 1;
    getTrack(dialog).replaceChildren(...wrappers.map(buildSlide));
    const thumbs = getThumbs(dialog);
    thumbs.hidden = !hasMultiple;
    thumbs.replaceChildren(
      ...(hasMultiple
        ? wrappers.map((w, i) => buildThumb(w, i, wrappers.length))
        : []),
    );
    for (const nav of dialog.querySelectorAll(NAV)) {
      if (nav instanceof HTMLElement) nav.hidden = !hasMultiple;
    }
  };

  const dialog = getDialog();
  if (!dialog || wrappers.length === 0) return;

  returnFocusTo = trigger;
  populate(dialog, wrappers);
  dialog.showModal();
  setCurrentIndex(dialog, clampIndex(startIndex, wrappers.length));
  scrollToSlide(dialog, getCurrentIndex(dialog), "instant");
};

/** @type {Record<string, (dialog: HTMLDialogElement) => void>} */
const KEY_ACTIONS = {
  ArrowLeft: (dialog) => navigate(dialog, -1),
  ArrowRight: (dialog) => navigate(dialog, 1),
  Home: (dialog) => goTo(dialog, 0),
  End: (dialog) => goTo(dialog, getSlides(dialog).length - 1),
};

/** Re-bind one event so repeated initialisation never stacks handlers. */
/** @param {EventTarget} target */
const rebind =
  (target) =>
  /**
   * @param {string} eventName
   * @param {EventListener} handler
   * @param {AddEventListenerOptions} [options]
   */
  (eventName, handler, options) => {
    target.removeEventListener(eventName, handler);
    target.addEventListener(eventName, handler, options);
  };

const dialogHandlers = {
  /** @param {Event} event */
  click: (event) => {
    /**
     * @param {HTMLDialogElement} dialog
     * @param {HTMLElement} nav
     */
    const handleNavClick = (dialog, nav) => {
      if (nav.getAttribute("aria-disabled") === "true") return;
      navigate(dialog, nav.dataset.nav === "prev" ? -1 : 1);
    };
    /** @param {Element} target */
    const shouldClose = (target) =>
      Boolean(target.closest(CLOSE)) || !target.closest(THUMBS);

    if (!(event.currentTarget instanceof HTMLDialogElement)) return;
    const nav = closestHtml(event, NAV);
    if (nav) return handleNavClick(event.currentTarget, nav);
    const thumb = closestHtml(event, THUMB);
    if (thumb) {
      return goTo(
        event.currentTarget,
        Number.parseInt(thumb.dataset.index || "", 10),
      );
    }
    if (event.target instanceof Element && shouldClose(event.target)) {
      return event.currentTarget.close();
    }
  },
  /** @param {Event} event */
  keydown: (event) => {
    if (!(event instanceof KeyboardEvent)) return;
    if (!(event.currentTarget instanceof HTMLDialogElement)) return;
    const action = KEY_ACTIONS[event.key];
    if (!action) return;
    event.preventDefault();
    action(event.currentTarget);
  },
  /** @param {Event} event */
  close: (event) => {
    if (!(event.currentTarget instanceof HTMLDialogElement)) return;
    getTrack(event.currentTarget).replaceChildren();
    getThumbs(event.currentTarget).replaceChildren();
    delete event.currentTarget.dataset.index;
    if (returnFocusTo?.isConnected) returnFocusTo.focus();
    returnFocusTo = null;
  },
  /** @param {Event} event */
  scroll: (event) => {
    /** @param {HTMLDialogElement} dialog */
    const syncFromScroll = (dialog) => {
      const track = getTrack(dialog);
      if (!track.clientWidth) return;
      const index = clampIndex(
        Math.round(track.scrollLeft / track.clientWidth),
        getSlides(dialog).length,
      );
      if (index !== getCurrentIndex(dialog)) setCurrentIndex(dialog, index);
    };

    const dialog =
      event.currentTarget instanceof Element
        ? event.currentTarget.closest("dialog")
        : null;
    if (dialog instanceof HTMLDialogElement) syncFromScroll(dialog);
  },
};

export const initImagePopup = () => {
  const dialog = getDialog();
  if (!dialog) return;

  const onDialog = rebind(dialog);
  onDialog("click", dialogHandlers.click);
  onDialog("keydown", dialogHandlers.keydown);
  onDialog("close", dialogHandlers.close);

  const track = getTrack(dialog);
  rebind(track)("scroll", dialogHandlers.scroll, { passive: true });
};
