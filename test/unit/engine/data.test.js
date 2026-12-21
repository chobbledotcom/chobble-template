import { parseFrontMatter } from "@chobble/engine/front-matter";
import { describe, expect, test } from "vitest";
import { mergeData, mergeDefinitions } from "#engine/Data/Merge.js";

describe("front matter", () => {
  test("JSON headers stop at the fence and leave Markdown rules alone", () => {
    expect(
      parseFrontMatter('---json\n{"title":"Post"}\n---\nText\n---\n'),
    ).toEqual({
      data: { title: "Post" },
      content: "Text\n---\n",
    });
  });

  test.each(["js", "javascript"])("rejects %s headers", (language) => {
    expect(() =>
      parseFrontMatter(`---${language}\n{ title: 'Post' }\n---`),
    ).toThrow(`Unsupported front matter language: ${language}`);
  });

  test("rejects a list in place of named fields", () => {
    expect(() => parseFrontMatter("---\n- one\n- two\n---")).toThrow(/mapping/);
  });
});

describe("data cascade", () => {
  test("overrides inherited lists only when the override reaches the cascade", () => {
    const configured = mergeDefinitions(
      { menu: { links: ["home"] } },
      { menu: { "override:links": ["shop"] } },
    );
    const inherited = { menu: { links: ["about"], label: "Main" } };
    expect(mergeData({}, inherited, configured)).toEqual({
      menu: { links: ["shop"], label: "Main" },
    });
    expect(inherited.menu.links).toEqual(["about"]);
  });

  test("resolves overrides already in JSON before applying module values", () => {
    const base = { "override:tags": ["guide"], title: "Guide" };
    expect(mergeData(base, { tags: ["page"], title: "Intro" })).toEqual({
      title: "Intro",
      tags: ["guide", "page"],
    });
  });

  test("preserves structured fields unless explicitly replaced", () => {
    const base = { author: { name: "Ada" }, image: "logo" };
    const image = { src: "photo.jpg" };
    expect(mergeData({}, base, { author: false, image })).toEqual({
      author: base.author,
      image,
    });
    expect(mergeData({}, base, { "override:author": false }).author).toBe(
      false,
    );
  });

  test("rejects reserved keys in both defaults and nested overrides", () => {
    const fields = { "override:__proto__": { name: "bad" } };
    expect(() => mergeData({ ...fields }, {})).toThrow(/Reserved data key/);
    expect(() => mergeData({}, { page: fields })).toThrow(/Reserved data key/);
  });
});
