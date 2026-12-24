import { parseFrontMatter } from "@chobble/engine/front-matter";
import { Tokenizer } from "liquidjs";
import { describe, expect, test } from "vitest";
import { normalizePageTags } from "#engine/data/collection-names.js";
import { mergeData } from "#engine/data/merge.js";
import { layoutKey, templateFileInfo } from "#engine/template-file-slug.js";
import { hasLiquid, readPositionalArgs } from "#engine/util/liquid-value.js";
import { dirContains, fileKey } from "#engine/util/path-normalizer.js";

test("dated and nested index slugs retain their parent route", () => {
  expect(
    templateFileInfo("./guides/2026-01-01-help/index.md", "src/"),
  ).toMatchObject({
    fileSlug: "help",
    filePathStem: "/guides/2026-01-01-help/index",
  });
  expect(
    templateFileInfo("src/guides/2026-01-01-help.md", "src/").fileSlug,
  ).toBe("help");
});

test("project watch keys preserve outside paths and distinguish sibling directories", () => {
  expect(fileKey(".")).toBe("./");
  expect(fileKey("src/page.md")).toBe("./src/page.md");
  expect(fileKey("../shared.md")).toBe("../shared.md");
  expect(dirContains("./src", "./src/news/index.md")).toBe(true);
  expect(dirContains("./src", "./src-copy/page.md")).toBe(false);
});

test("invalid collection declarations report the originating template", () => {
  expect(() => normalizePageTags(42, "news/story.md")).toThrow(
    /tags.*news\/story\.md.*42/,
  );
});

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
  test("a nested override replaces the list without changing its parent", () => {
    const configured = { menu: { "override:links": ["shop"] } };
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

  test("a page can extend frozen defaults without changing sibling pages", () => {
    const defaults = { menu: Object.freeze({ title: "Home" }) };
    const page = mergeData({}, defaults, { menu: { title: "News" } });
    expect(page.menu.title).toBe("News");
    expect(mergeData({}, defaults).menu.title).toBe("Home");
  });

  test("an object replacing a scalar stays independent of later layers", () => {
    const logo = { src: "default.svg" };
    const result = mergeData(
      {},
      { logo: "icon" },
      { logo },
      { logo: { src: "page.svg" } },
    );
    expect(result.logo.src).toBe("page.svg");
    expect(logo.src).toBe("default.svg");
  });

  test("rejects reserved keys in both defaults and nested overrides", () => {
    const fields = { "override:__proto__": { name: "bad" } };
    expect(() => mergeData({ ...fields }, {})).toThrow(/Reserved data key/);
    expect(() => mergeData({}, { page: fields })).toThrow(/Reserved data key/);
  });
});

test("readPositionalArgs reads comma- and space-separated shortcode args", () => {
  const readShortcodeArgs = (source) => {
    const tokenizer = new Tokenizer(source);
    return readPositionalArgs(tokenizer, () => tokenizer.readValue()).map(
      (token) => token.content ?? token.getText(),
    );
  };
  expect(readShortcodeArgs('"a", "b"')).toEqual(["a", "b"]);
  expect(readShortcodeArgs('"a" "b"')).toEqual(["a", "b"]);
  expect(readShortcodeArgs("")).toEqual([]);
  expect(readShortcodeArgs("   ")).toEqual([]);
});

test("hasLiquid detects Liquid expressions and tags", () => {
  expect(hasLiquid("plain text")).toBe(false);
  expect(hasLiquid("Hello {{ name }}")).toBe(true);
  expect(hasLiquid("{% if ok %}yes{% endif %}")).toBe(true);
});

test("layoutKey respects override:layout before front matter, local, and global", () => {
  expect(
    layoutKey({ "override:layout": false }, { layout: "a" }, { layout: "b" }),
  ).toBe(false);
  expect(layoutKey({ layout: "page" }, { layout: "a" }, { layout: "b" })).toBe(
    "page",
  );
  expect(layoutKey({}, { layout: "a" }, { layout: "b" })).toBe("a");
  expect(layoutKey({}, {}, { layout: "b" })).toBe("b");
});
