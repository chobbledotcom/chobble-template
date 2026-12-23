// Design System JavaScript
// Slider functionality, marquees, parallax, and video playback
// All functionality is scoped to elements within .design-system containers

import { onReady } from "#public/utils/on-ready.js";
import { initSliders } from "#public/utils/slider-core.js";

const SCOPE = ".design-system";

const init = () => {
  /**
   * @param {Element} el
   */
  const applyParallaxOffset = (el) => {
    if (!(el.firstElementChild instanceof HTMLElement)) return;
    const rect = el.getBoundingClientRect();
    const progress =
      (window.innerHeight - rect.top) / (window.innerHeight + rect.height);
    const offset = (progress - 0.5) * 20;
    el.firstElementChild.style.transform = `translateY(${offset}%)`;
  };

  const initParallax = () => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

    // Fixed lookup for initially observed elements; only visible elements own a RAF.
    /** @param {Element} el @returns {[Element, { frame: number | null }]} */
    const initialEntry = (el) => [el, { frame: null }];
    const animations = new WeakMap(
      Array.from(document.querySelectorAll(`${SCOPE} .parallax`), initialEntry),
    );
    /** @param {Element} el */
    const startTick = (el) => {
      const state = animations.get(el);
      if (!state) return;
      applyParallaxOffset(el);
      state.frame = requestAnimationFrame(() => startTick(el));
    };
    /**
     * @param {Element} el
     * @param {{ frame: number | null }} state
     * @param {boolean} entered
     */
    const setVisible = (el, state, entered) => {
      el.classList.toggle("parallax-active", entered);
      if (state.frame !== null) cancelAnimationFrame(state.frame);
      state.frame = entered ? requestAnimationFrame(() => startTick(el)) : null;
    };
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          const state = animations.get(entry.target);
          if (state) setVisible(entry.target, state, entry.isIntersecting);
        }
      },
      { rootMargin: "50px 0px" },
    );
    for (const el of document.querySelectorAll(`${SCOPE} .parallax`)) {
      observer.observe(el);
    }
  };

  /**
   * @param {Element} el
   * @param {Element} parent
   */
  const cloneAsHidden = (el, parent) => {
    const clone = el.cloneNode(true);
    if (!(clone instanceof Element)) return;
    clone.setAttribute("aria-hidden", "true");
    if (clone.tagName === "A") clone.setAttribute("tabindex", "-1");
    parent.appendChild(clone);
  };

  /**
   * @param {Element} track
   * @param {Element[]} originals
   * @param {number} minWidth
   */
  const fillTrack = (track, originals, minWidth) => {
    while (track.scrollWidth < minWidth) {
      for (const child of originals) cloneAsHidden(child, track);
    }
  };

  const initMarquees = () => {
    const marquees = Array.from(
      document.querySelectorAll(`${SCOPE} .marquee-images`),
    ).flatMap((container) => {
      const track = container.querySelector(".marquee-images__track");
      return container instanceof HTMLElement &&
        track &&
        track.children.length > 0
        ? [{ container, track }]
        : [];
    });
    for (const { container, track } of marquees) {
      fillTrack(track, [...track.children], container.offsetWidth);
      for (const child of [...track.children]) cloneAsHidden(child, track);

      container.classList.add("marquee-images--ready");
    }
  };

  const initVideoFacades = () => {
    for (const button of document.querySelectorAll(`${SCOPE} .video-facade`)) {
      button.addEventListener("click", () => {
        const template = button.querySelector("template");
        if (!template) return;
        const wrapper = document.createElement("div");
        wrapper.className = "video-wrapper";
        wrapper.appendChild(template.content.cloneNode(true));
        button.replaceWith(wrapper);
      });
    }
  };

  /**
   * Whether a message from a YouTube player says the video is playing.
   * State 1 is "playing"; it arrives either as a state change or inside
   * the player's periodic info delivery.
   * @param {unknown} raw
   */
  const isPlayingMessage = (raw) => {
    if (typeof raw !== "string") return false;
    const isStateChange = raw.includes('"onStateChange"');
    if (!isStateChange && !raw.includes('"infoDelivery"')) return false;
    const info = JSON.parse(raw).info;
    return (isStateChange ? info : info?.playerState) === 1;
  };

  /**
   * Fade out a YouTube background's thumbnail once its video is playing.
   * A player only reports its state to a window that asked to listen.
   */
  const initVideoBackgrounds = () => {
    const players = Array.from(
      document.querySelectorAll(`${SCOPE} [data-youtube-video]`),
    ).flatMap((container) => {
      const iframe = container.querySelector("iframe");
      const thumbnail = container.querySelector(".video-background__thumbnail");
      return iframe ? [{ iframe, thumbnail }] : [];
    });
    if (players.length === 0) return;

    window.addEventListener("message", (event) => {
      if (!isPlayingMessage(event.data)) return;
      players
        .find((player) => player.iframe.contentWindow === event.source)
        ?.thumbnail?.classList.add("is-hidden");
    });

    for (const player of players) {
      const subscribe = () =>
        player.iframe.contentWindow?.postMessage(
          '{"event":"listening","id":"1","channel":"widget"}',
          "*",
        );
      player.iframe.addEventListener("load", subscribe);
      subscribe();
    }
  };

  // Smooth scroll for anchor links within design system
  for (const anchor of document.querySelectorAll(`${SCOPE} a[href^="#"]`)) {
    anchor.addEventListener("click", (e) => {
      const href = anchor.getAttribute("href");
      if (!href || href === "#") return;

      const target = document.querySelector(href);
      if (target) {
        e.preventDefault();
        target.scrollIntoView({ behavior: "smooth", block: "start" });
        history.pushState(null, "", href);
      }
    });
  }

  // Parallax - translate image based on scroll position
  initParallax();

  // Initialize sliders within design system with default settings
  initSliders(`${SCOPE} .slider-container`, {
    itemSelector: ":scope > *",
    defaultWidth: 340,
  });

  initMarquees();

  initVideoFacades();
  initVideoBackgrounds();
};

onReady(init);
