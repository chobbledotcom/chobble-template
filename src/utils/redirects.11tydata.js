export default {
  layout: false,
  eleventyExcludeFromCollections: true,
  permalink: "{{ redirect.from }}/index.html",
  pagination: {
    data: "collections.all",
    size: 1,
    alias: "redirect",
    /** @param {import("#lib/types").EleventyCollectionItem[]} pages */
    before: (pages) =>
      pages.flatMap(({ data, url }) => {
        if (typeof data.redirect_from === "string") {
          return [{ from: data.redirect_from, to: url }];
        }
        if (!Array.isArray(data.redirect_from)) return [];
        return data.redirect_from.map((from) => ({ from, to: url }));
      }),
  },
};
