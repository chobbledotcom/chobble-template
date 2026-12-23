import { createElement } from "#public/utils/dom.js";

const PAGE_SIZE = 10;

/**
 * The site's path prefix, read from the bundle script tag so search works
 * when the site is served from a subdirectory. Defaults to "/" when the
 * attribute is absent.
 */
const pathPrefix = () =>
  document
    .querySelector("script[data-path-prefix]")
    ?.getAttribute("data-path-prefix") || "/";

export const initSearch = () => {
  const loadPagefind = async () => {
    if (window.pagefind) return window.pagefind;
    const pagefind = await import(`${pathPrefix()}pagefind/pagefind.js`);
    await pagefind.options({ baseUrl: pathPrefix() });
    await pagefind.init();
    return pagefind;
  };

  /** @param {PagefindResultData} result */
  const renderResult = (result) => {
    const card = createElement("li", "search-result");

    const link = createElement("a", "search-result__link");
    link.href = result.url;

    if (result.meta?.image) {
      const img = createElement("img", "search-result__image");
      img.src = result.meta.image;
      img.alt = "";
      img.loading = "lazy";
      link.appendChild(img);
    }

    const body = createElement("div", "search-result__body");

    const title = createElement("h3", "");
    title.textContent = result.meta.title;
    body.appendChild(title);

    if (result.excerpt) {
      const excerpt = document.createElement("p");
      excerpt.innerHTML = result.excerpt;
      body.appendChild(excerpt);
    }

    link.appendChild(body);
    card.appendChild(link);
    return card;
  };

  /**
   * @param {{
   *   list: Element,
   *   message: Element,
   *   loadMore: HTMLElement,
   *   input: HTMLInputElement | null,
   *   labels: { noResults: string, one: string, other: string },
   * }} elements
   */
  const createSearchController = (elements) => {
    /** @returns {{ results: PagefindSearchResult[], shown: number }} */
    const createState = () => ({ results: [], shown: 0 });
    const state = createState();

    const showMore = async () => {
      const next = state.results.slice(state.shown, state.shown + PAGE_SIZE);
      const loaded = await Promise.all(next.map((r) => r.data()));
      for (const result of loaded) {
        elements.list.appendChild(renderResult(result));
      }
      state.shown += next.length;
      elements.loadMore.hidden = state.shown >= state.results.length;
    };

    /** @param {string} query */
    const runSearch = async (query) => {
      const pagefind = await loadPagefind();
      const search = await pagefind.search(query);
      state.results = search.results;
      state.shown = 0;
      elements.list.innerHTML = "";

      if (state.results.length === 0) {
        elements.message.textContent = elements.labels.noResults;
        elements.loadMore.hidden = true;
        return;
      }

      // The count in the page language: one/other plural forms from
      // #search-results' data attributes, {count} standing for the number. An
      // unset lang (never so on a built page) uses the default locale.
      const locales = [document.documentElement.lang].filter(Boolean);
      const form = new Intl.PluralRules(locales).select(state.results.length);
      const { one, other } = elements.labels;
      elements.message.textContent = (form === "one" ? one : other).replace(
        "{count}",
        String(state.results.length),
      );
      await showMore();
    };

    elements.loadMore.addEventListener("click", showMore);

    return { runSearch, input: elements.input };
  };

  const readQueryParam = () =>
    new URLSearchParams(window.location.search).get("q");

  /**
   * @param {{ runSearch: (query: string) => Promise<void>, input: HTMLInputElement | null }} controller
   * @returns {(e: Event) => void}
   */
  const handleSubmit = (controller) => (e) => {
    e.preventDefault();
    const query = controller.input?.value?.trim();
    if (!query) return;
    const url = new URL(window.location.href);
    url.searchParams.set("q", query);
    window.history.replaceState(null, "", url);
    controller.runSearch(query);
  };

  /** @param {DOMStringMap} dataset */
  const readLabels = (dataset) => ({
    noResults: dataset.noResultsLabel || "",
    one: dataset.resultCountOneLabel || "",
    other: dataset.resultCountOtherLabel || "",
  });

  /** @param {HTMLElement} container */
  const readElements = (container) => {
    const loadMore = container.querySelector(".search-load-more");
    if (!(loadMore instanceof HTMLElement)) return null;
    const list = container.querySelector(".search-results-list");
    const message = container.querySelector(".search-message");
    if (!list || !message) return null;
    const form = container.parentElement?.querySelector(".search-box");
    const input = form?.querySelector("input[type='search']");
    return {
      form,
      elements: {
        list,
        message,
        loadMore,
        input: input instanceof HTMLInputElement ? input : null,
        labels: readLabels(container.dataset),
      },
    };
  };

  const container = document.querySelector("#search-results");
  if (!(container instanceof HTMLElement)) return;
  const setup = readElements(container);
  if (!setup) return;
  const controller = createSearchController(setup.elements);

  if (setup.form) {
    setup.form.addEventListener("submit", handleSubmit(controller));
  }

  const query = readQueryParam();
  if (query) {
    if (controller.input) controller.input.value = query;
    controller.runSearch(query);
  }
};
