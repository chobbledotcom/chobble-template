import { execFileSync } from "node:child_process";
import {
  parseFrontMatter,
  stringifyFrontMatter,
} from "@chobble/engine/front-matter";
import { describe, expect, test } from "vitest";
import { resolveComputed } from "#engine/data/computed-data.js";
import {
  defaultPermalink,
  outputLocations,
} from "#engine/template-permalink.js";
import { parseIsoDate } from "#engine/util/date-parse.js";
import { useSharedSite } from "#test/test-site-factory.js";
import { runEngine } from "#test/test-utils/run-engine.js";
import { createTempFile, fs, path, withTempDir } from "#test/test-utils.js";

const readIndex = (dir) =>
  fs.readFileSync(path.join(dir, "_site/index.html"), "utf8");

const buildWithConfig = (dir, config) => {
  createTempFile(dir, ".eleventy.js", config);
  runEngine(dir);
};

describe("front matter", () => {
  test("preserves blank lines in a CRLF body after a BOM and YAML header", () => {
    const source = "\uFEFF---yml\r\ntitle: News\r\n---  \r\n\r\nBody\r\n";
    expect(parseFrontMatter(source)).toEqual({
      data: { title: "News" },
      content: "\r\nBody\r\n",
    });
  });

  test("a comment-only YAML header leaves the body intact", () => {
    expect(parseFrontMatter("---\n  # Draft\n---\nNews")).toEqual({
      content: "News",
      data: {},
    });
  });

  test("a Markdown rule inside a review is not a second header", () => {
    const content = "---\nrating: 1\n---\nReview\n";
    const stored = stringifyFrontMatter(content, { rating: 5 });
    expect(parseFrontMatter(stored)).toEqual({ data: { rating: 5 }, content });
  });

  test("data-only readers reject JavaScript instead of executing it", () => {
    expect(() => parseFrontMatter("---js\n{ rating: 5 }\n---")).toThrow(
      /unsupported front matter language: js/i,
    );
  });

  test("rejects executable front matter with the template path", () => {
    withTempDir("js-header", (dir) => {
      createTempFile(
        dir,
        "index.liquid",
        "---javascript\n{ title: 'Example' }\n---\n{{ title }}",
      );
      expect(() => buildWithConfig(dir, "export default () => {};")).toThrow(
        /index\.liquid[\s\S]*Unsupported front matter language: javascript/,
      );
    });
  });

  test.each([
    ["page: null", /reserved template data: page .*post\.md/],
    ["page: { url: /other/ }", /reserved template data: page\.url .*post\.md/],
    [
      "templateEngineOverride: false",
      /Unsupported templateEngineOverride .*post\.md/,
    ],
  ])("rejects conflicting template metadata: %s", (header, message) => {
    withTempDir("page-metadata", (dir) => {
      createTempFile(dir, "post.md", `---\n${header}\n---\n{{ title }}`);
      expect(() => buildWithConfig(dir, "export default () => {};")).toThrow(
        message,
      );
    });
  });

  test("reports an unclosed header with the template path", () => {
    withTempDir("open-header", (dir) => {
      createTempFile(dir, "post.md", "---\ntitle: Lost\n");
      expect(() => buildWithConfig(dir, "export default () => {};")).toThrow(
        /post\.md[\s\S]*Missing closing ---/,
      );
    });
  });
});

describe("passthrough copies", () => {
  const build = (dir, copies) =>
    buildWithConfig(
      dir,
      `export default config => {
         config.passthroughCopies = ${JSON.stringify(copies)};
         return { dir: { input: "src" } };
       };`,
    );

  test("publishes the same favicon under assets and at the site root", () => {
    withTempDir("favicon", (dir) => {
      fs.mkdirSync(path.join(dir, "src/assets/favicon"), { recursive: true });
      const icon = Buffer.from([0, 255, 128, 1]);
      createTempFile(dir, "src/assets/favicon/site.ico", icon);
      build(dir, { "src/assets": true, "src/assets/favicon/*": "/" });
      for (const file of ["assets/favicon/site.ico", "site.ico"]) {
        expect(fs.readFileSync(path.join(dir, "_site", file))).toEqual(icon);
      }
    });
  });

  test("leaves templates in a static directory unrendered", () => {
    withTempDir("static-html", (dir) => {
      fs.mkdirSync(path.join(dir, "src/files"), { recursive: true });
      createTempFile(dir, "src/files/help.html", "{{ page.url }}");
      build(dir, { "src/files": true });
      const output = path.join(dir, "_site/files");
      expect(fs.readdirSync(output)).toEqual(["help.html"]);
      expect(fs.readFileSync(path.join(output, "help.html"), "utf8")).toBe(
        "{{ page.url }}",
      );
    });
  });

  test("rejects an invalid copy destination even when the directory is empty", () => {
    withTempDir("copy-target", (dir) => {
      fs.mkdirSync(path.join(dir, "src/files"), { recursive: true });
      expect(() => build(dir, { "src/files": false })).toThrow(
        /Expected an output path.*src\/files/,
      );
    });
  });

  test("rejects conflicting destinations before copying either file", () => {
    withTempDir("copy-conflict", (dir) => {
      fs.mkdirSync(path.join(dir, "src"));
      createTempFile(dir, "src/first.txt", "first");
      createTempFile(dir, "src/second.txt", "second");
      const rules = { "src/first.txt": "out.txt", "src/second.txt": "out.txt" };
      expect(() => build(dir, rules)).toThrow(
        /both .*first.*second.*out\.txt/i,
      );
      expect(fs.existsSync(path.join(dir, "_site/out.txt"))).toBe(false);
    });
  });

  test("rejects a sibling path sharing the output directory prefix", () => {
    withTempDir("copy-escape", (dir) => {
      fs.mkdirSync(path.join(dir, "src"));
      createTempFile(dir, "src/data.txt", "private");
      const rules = { "src/data.txt": "../_site-other/data.txt" };
      expect(() => build(dir, rules)).toThrow(/must stay inside/);
      expect(fs.existsSync(path.join(dir, "_site-other/data.txt"))).toBe(false);
    });
  });
});

test("global overrides replace one list without dropping sibling defaults", () => {
  withTempDir("global-override", (dir) => {
    fs.mkdirSync(path.join(dir, "_data"));
    createTempFile(
      dir,
      "_data/nav.json",
      JSON.stringify({ menu: ["Home"], footer: ["Terms"], title: "News" }),
    );
    createTempFile(
      dir,
      "index.liquid",
      '{{ nav.title }}: {{ nav.menu | join: "," }} / {{ nav.footer | join: "," }}',
    );
    buildWithConfig(
      dir,
      `export default config => {
         config.globalData.nav = { footer: ["About"], "override:menu": ["Stories"] };
       };`,
    );
    expect(readIndex(dir)).toBe("News: Stories / Terms,About");
  });
});

test("a Markdown layout leaves the rendered page body intact", () => {
  withTempDir("markdown-layout", (dir) => {
    fs.mkdirSync(path.join(dir, "_includes"));
    createTempFile(dir, "_includes/post.md", "# Heading\n\n{{ content }}");
    createTempFile(dir, "index.md", "---\nlayout: post.md\n---\n`**literal**`");
    buildWithConfig(dir, "export default () => ({});");
    expect(readIndex(dir).trim()).toBe(
      "<h1>Heading</h1>\n<p><code>**literal**</code></p>",
    );
  });
});

test("a literal Markdown body keeps its formatting in each paginated layout", () => {
  withTempDir("literal-markdown", (dir) => {
    fs.mkdirSync(path.join(dir, "_includes"));
    createTempFile(dir, "_includes/frame.html", "{{ city }}:{{ content }}");
    createTempFile(
      dir,
      "index.md",
      "---\nlayout: frame\ncities: [York, Leeds]\npagination: { data: cities, size: 1, alias: city }\n---\n**Visit**",
    );
    buildWithConfig(dir, "export default () => {};");
    expect(readIndex(dir).trim()).toBe("York:<p><strong>Visit</strong></p>");
    expect(
      fs.readFileSync(path.join(dir, "_site/1/index.html"), "utf8").trim(),
    ).toBe("Leeds:<p><strong>Visit</strong></p>");
  });
});

test("identical computed text and Markdown body render with their own syntax", () => {
  withTempDir("computed-markdown", (dir) => {
    fs.mkdirSync(path.join(dir, "_includes"));
    createTempFile(dir, "_includes/frame.html", "{{ label }}:{{ content }}");
    createTempFile(
      dir,
      "index.md",
      "---\nlayout: frame\nname: Home\neleventyComputed:\n  label: '**{{ name }}**'\n---\n**{{ name }}**",
    );
    buildWithConfig(dir, "export default () => {};");
    expect(readIndex(dir).trim()).toBe("**Home**:<p><strong>Home</strong></p>");
  });
});

test.each([
  "index.md",
  "*.md",
  "missing",
])("rejects a non-directory input instead of publishing partial output: %s", (input) => {
  withTempDir("source-directory", (dir) => {
    createTempFile(dir, "index.md", "Home");
    expect(() =>
      buildWithConfig(
        dir,
        `export default () => ({ dir: { input: "${input}" } });`,
      ),
    ).toThrow(`Expected an existing input directory, got "${input}".`);
  });
});

test("the final deployment prefix applies to links generated by site transforms", () => {
  withTempDir("prefix-order", (dir) => {
    fs.mkdirSync(path.join(dir, "posts"));
    createTempFile(
      dir,
      "posts/index.liquid",
      '{{ "**Story**" | renderContent: "md" }}',
    );
    buildWithConfig(
      dir,
      `export default config => {
         config.transformHtml = html => '<a href="/story/">' + html.trim() + '</a>';
         return { dir: { input: "posts", output: "public" }, pathPrefix: "/blog/" };
       };`,
    );
    expect(fs.readFileSync(path.join(dir, "public/index.html"), "utf8")).toBe(
      '<a href="/blog/story/"><p><strong>Story</strong></p></a>',
    );
  });
});

test("only published, non-empty HTML goes through HTML processing", () => {
  withTempDir("html-only", (dir) => {
    const feed = '<entry><a href="/post/">News</a></entry>';
    createTempFile(
      dir,
      "feed.liquid",
      `---\npermalink: /feed.xml\n---\n${feed}`,
    );
    createTempFile(dir, "index.html", "");
    createTempFile(dir, "draft.md", "---\npermalink: false\n---\nDraft");
    buildWithConfig(
      dir,
      `export default config => {
         config.transformHtml = () => { throw new Error("Unexpected HTML"); };
         return { pathPrefix: "/blog/" };
       };`,
    );
    expect(fs.readFileSync(path.join(dir, "_site/feed.xml"), "utf8")).toBe(
      feed,
    );
    expect(readIndex(dir)).toBe("");
    expect(fs.existsSync(path.join(dir, "_site/draft"))).toBe(false);
  });
});

test("an HTML processor that drops a page fails with its destination", () => {
  withTempDir("html-result", (dir) => {
    createTempFile(dir, "index.html", "Home");
    expect(() =>
      buildWithConfig(
        dir,
        "export default config => { config.transformHtml = async () => {}; };",
      ),
    ).toThrow(/transformHtml.*string.*index\.html/);
  });
});

test("repeated writes and new engines read changed templates", () => {
  withTempDir("engine-cache", (dir) => {
    fs.mkdirSync(path.join(dir, "src"));
    createTempFile(dir, "src/index.liquid", "Old");
    createTempFile(
      dir,
      ".eleventy.js",
      'export default () => ({ dir: { input: "src" } });',
    );
    const script = `
      import Core from "@chobble/engine";
      import { readFileSync, writeFileSync } from "node:fs";
      const engine = new Core();
      await engine.write();
      writeFileSync("src/index.liquid", "Updated");
      await engine.write();
      console.log("Second render:", readFileSync("_site/index.html", "utf8"));
      writeFileSync("src/index.liquid", "New");
      await new Core().write();
    `;
    const output = execFileSync(
      process.execPath,
      ["--input-type=module", "-e", script],
      { cwd: dir, encoding: "utf8" },
    );
    expect(output).toContain("Second render: Updated");
    expect(readIndex(dir)).toBe("New");
  });
});

// Use Node's real module cache, loader hooks and WebSocket outside Vitest's DOM.
// Two-edit tests allow the same 5s for both events and the child process.
const runWatchingEngine = (dir, runMode, action, timeout = 5000) => {
  const script = `
    import Core from "@chobble/engine";
    import { once } from "node:events";
    import { readFileSync, unlinkSync, writeFileSync } from "node:fs";
    const core = new Core({ runMode: "${runMode}", incremental: true, quietMode: true });
    try {
      await core.watch();
      ${action}
    } finally {
      await core.close();
    }
  `;
  return execFileSync(
    process.execPath,
    ["--input-type=module", "--eval", script],
    { cwd: dir, encoding: "utf8", timeout },
  );
};

test("editing a cached Liquid include updates both the page and its layout", () => {
  withTempDir("watch-include", (dir) => {
    fs.mkdirSync(path.join(dir, "_includes"));
    const part = "{% include 'part.html' %}";
    createTempFile(dir, "_includes/part.html", "Old");
    createTempFile(dir, "_includes/frame.html", `${part}:{{ content }}`);
    createTempFile(
      dir,
      "index.liquid",
      `---\nlayout: frame.html\n---\n${part}`,
    );
    createTempFile(
      dir,
      ".eleventy.js",
      `export default config => {
         config.liquidCache = true;
         config.on("eleventy.afterwatch", () => process.emit("rebuilt"));
       };`,
    );
    const output = runWatchingEngine(
      dir,
      "watch",
      `console.log(readFileSync("_site/index.html", "utf8"));
       const rebuilt = once(process, "rebuilt");
       writeFileSync("_includes/part.html", "New");
       await rebuilt;`,
    );
    expect(output).toContain("Old:Old");
    expect(readIndex(dir)).toBe("New:New");
  });
});

test("gitignore distinguishes nested directory names from anchored paths", () => {
  withTempDir("ignore-depth", (dir) => {
    createTempFile(
      dir,
      ".gitignore",
      "drafts/\n/src/private/\nsrc/local/\n*.skip.md\n",
    );
    const hidden = ["drafts", "posts/drafts", "private", "local"];
    const visible = ["posts/private", "posts/local", "draftsmanship"];
    for (const folder of [...hidden, ...visible]) {
      fs.mkdirSync(path.join(dir, "src", folder), { recursive: true });
      createTempFile(dir, `src/${folder}/index.md`, "Post");
    }
    createTempFile(dir, "src/posts/secret.skip.md", "Hidden");
    buildWithConfig(dir, 'export default () => ({ dir: { input: "src" } });');
    const published = (folder) =>
      fs.existsSync(path.join(dir, "_site", folder, "index.html"));
    expect([...hidden, "posts/secret.skip"].filter(published)).toEqual([]);
    expect(visible.filter(published)).toEqual(visible);
  });
});

test("removing an ignore rule publishes the page and watches later edits", () => {
  withTempDir("watch-ignores", (dir) => {
    fs.mkdirSync(path.join(dir, "src/drafts"), { recursive: true });
    createTempFile(dir, "src/.eleventyignore", "drafts/\n");
    createTempFile(dir, "src/drafts/item.liquid", "First");
    createTempFile(
      dir,
      ".eleventy.js",
      `export default config => {
         config.on("eleventy.afterwatch", () => process.emit("rebuilt"));
         return { dir: { input: "src" } };
       };`,
    );
    runWatchingEngine(
      dir,
      "watch",
      `const { default: assert } = await import("node:assert/strict");
       const { existsSync } = await import("node:fs");
       const page = "_site/drafts/item/index.html";
       assert.equal(existsSync(page), false);
       const published = once(process, "rebuilt");
       writeFileSync("src/.eleventyignore", "");
       await published;
       assert.equal(readFileSync(page, "utf8"), "First");
       const updated = once(process, "rebuilt");
       writeFileSync("src/drafts/item.liquid", "Second");
       await updated;`,
    );
    expect(
      fs.readFileSync(path.join(dir, "_site/drafts/item/index.html"), "utf8"),
    ).toBe("Second");
  });
}, 5000);

test("a re-exported config dependency reloads through a package alias", () => {
  withTempDir("config-reload", (dir) => {
    const write = (file, text) => createTempFile(dir, file, text);
    fs.mkdirSync(path.join(dir, "src"));
    write(
      "package.json",
      JSON.stringify({
        type: "module",
        imports: { "#settings": "./settings.js", "#title": "./title.js" },
      }),
    );
    write("settings.js", 'export { default } from "#title";');
    write("title.js", 'export default "Before";');
    write("src/index.liquid", "{{ title }}");
    write(
      ".eleventy.js",
      `import title from "#settings";
       export default config => {
         config.globalData.title = title;
         config.on("eleventy.afterwatch", () => process.emit("rebuilt"));
         return { dir: { input: "src" } };
       };`,
    );

    const result = runWatchingEngine(
      dir,
      "watch",
      `const read = () => readFileSync("_site/index.html", "utf8");
       const initial = read();
       const rebuilt = once(process, "rebuilt");
       writeFileSync("title.js", 'export default "After";');
       await rebuilt;
       console.log(JSON.stringify([initial, read()]));`,
    );
    expect(result).toContain('["Before","After"]');
  });
});

test("a post edit refreshes collection bodies and navigation in a layout include", () => {
  withTempDir("watch-collections", (dir) => {
    fs.mkdirSync(path.join(dir, "_includes"));
    const write = (file, text) => createTempFile(dir, file, text);
    write(
      ".eleventy.js",
      `export default config => {
         config.addCollection("menu", api => api.getFilteredByTag("news"));
         config.on("eleventy.afterwatch", () => process.emit("rebuilt"));
       };`,
    );
    write("index.liquid", "---\nlayout: shell\n---\nHome");
    write("_includes/shell.html", "{% include 'nav.html' %}:{{ content }}");
    write("_includes/nav.html", "{{ collections.menu[0].data.title }}");
    write(
      "feed.liquid",
      "---\neleventyExcludeFromCollections: true\n---\n{% for item in collections.news %}{{ item.data.title }}:{{ item.content }};{% endfor %}",
    );
    write(
      "fixed.liquid",
      "---\ntags: news\ntitle: Fixed\ndate: 2026-01-02\n---\nOther",
    );
    write(
      "post.liquid",
      "---\ntags: news\ntitle: Old\ndate: 2026-01-01\n---\nFirst",
    );
    runWatchingEngine(
      dir,
      "watch",
      `const rebuilt = once(process, "rebuilt");
       writeFileSync("post.liquid", ${JSON.stringify("---\ntags: news\ntitle: New\ndate: 2026-01-01\n---\nSecond")});
       await rebuilt;`,
    );
    expect(readIndex(dir)).toBe("New:Home");
    expect(
      fs.readFileSync(path.join(dir, "_site/feed/index.html"), "utf8"),
    ).toBe("New:Second;Fixed:Other;");
  });
});

// This subprocess waits for two real filesystem debounce and rebuild cycles.
test("moving a page between tags rebuilds the former listing only once", () => {
  withTempDir("tag-change", (dir) => {
    fs.mkdirSync(path.join(dir, "src"));
    const write = (file, text) => createTempFile(dir, file, text);
    write(
      ".eleventy.js",
      `export default config => {
         config.on("eleventy.afterwatch", () => process.emit("rebuilt"));
         return { dir: { input: "src" } };
       };`,
    );
    write("src/moving.liquid", "---\ntags: red\n---\nFirst");
    for (const tag of ["red", "blue"]) {
      write(`src/${tag}-item.liquid`, `---\ntags: ${tag}\n---\nFixed`);
      write(
        `src/${tag}.liquid`,
        `---
pagination: { data: collections.${tag}, size: 10, alias: items }
eleventyExcludeFromCollections: true
---
{% for item in items %}{{ item.content }}{% endfor %}`,
      );
    }

    runWatchingEngine(
      dir,
      "watch",
      `const { renameSync } = await import("node:fs");
       // Start each edit with an empty destination to observe exactly what was written.
       renameSync("_site", "First");
       for (const text of ["Second", "Third"]) {
         const rebuilt = once(process, "rebuilt");
         writeFileSync("src/moving.liquid", ${JSON.stringify("---\ntags: blue\n---\n")} + text);
         await rebuilt;
         renameSync("_site", text);
       }`,
    );
    const outputs = (build) => fs.readdirSync(path.join(dir, build)).sort();
    expect(outputs("Second")).toEqual(["blue", "moving", "red"]);
    expect(outputs("Third")).toEqual(["blue", "moving"]);
    const listing = (build, tag) =>
      fs.readFileSync(path.join(dir, build, tag, "index.html"), "utf8");
    expect(listing("Second", "red")).toBe("Fixed");
    expect(listing("Third", "blue")).toContain("Third");
  });
}, 5000);

test.each([
  "layout: false",
  'layout: ""',
  "override:layout: false",
])("%s excludes the inherited layout's data as well as its wrapper", (setting) => {
  withTempDir("no-layout", (dir) => {
    fs.mkdirSync(path.join(dir, "_includes"));
    createTempFile(
      dir,
      "_includes/base.html",
      "---\nlabel: Inherited\n---\n<main>{{ content }}</main>",
    );
    createTempFile(
      dir,
      "index.liquid",
      `---\n${setting}\n---\n{{ label | default: "Plain" }}`,
    );
    buildWithConfig(
      dir,
      'export default config => { config.globalData.layout = "base.html"; };',
    );
    expect(readIndex(dir).trim()).toBe("Plain");
  });
});

test("directory defaults cascade by input path before local overrides", () => {
  withTempDir("directory-defaults", (dir) => {
    fs.mkdirSync(path.join(dir, "src/docs/api"), { recursive: true });
    const body = '{{ trail | join: "/" }}:{{ label }}';
    createTempFile(dir, "src/index.liquid", body);
    createTempFile(dir, "src/docs/api/api.liquid", body);
    createTempFile(
      dir,
      "src/docs/api/api.11tydata.js",
      'export default { trail: ["local"], label: "Local" };',
    );
    buildWithConfig(
      dir,
      `export default config => {
         config.directoryData = {
           docs: { trail: ["docs"] },
           "docs/api": { trail: ["api"], label: "Default" },
           api: { trail: ["wrong"] },
         };
         return { dir: { input: "src" } };
       };`,
    );
    expect(readIndex(dir)).toBe(":");
    expect(
      fs.readFileSync(path.join(dir, "_site/docs/api/index.html"), "utf8"),
    ).toBe("docs/api/local:Local");
  });
});

test("a directory can disable a missing global layout", () => {
  withTempDir("directory-layout", (dir) => {
    fs.mkdirSync(path.join(dir, "pages"));
    createTempFile(
      dir,
      "pages/pages.11tydata.js",
      "export default {layout: null};",
    );
    createTempFile(dir, "pages/index.liquid", "{{ page.url }}");
    buildWithConfig(
      dir,
      'export default config => { config.globalData.layout = "missing.html"; };',
    );
    expect(
      fs.readFileSync(path.join(dir, "_site/pages/index.html"), "utf8"),
    ).toBe("/pages/");
  });
});

test("changes to a parent layout reach pages using a shorthand child layout", () => {
  withTempDir("parent-layout", (dir) => {
    fs.mkdirSync(path.join(dir, "src/_includes"), { recursive: true });
    const write = (file, text) => createTempFile(dir, file, text);
    write("src/index.liquid", "---\nlayout: news.post\n---\nHello");
    write("src/_includes/news.post.liquid", "Wrong layout");
    write(
      "src/_includes/news.post.html",
      "---\nlayout: base\n---\n<b>{{ content }}</b>",
    );
    write("src/_includes/base.html", "<main>{{ content }}</main>");
    write(
      ".eleventy.js",
      `export default config => {
         config.on("eleventy.afterwatch", () => process.emit("rebuilt"));
         return { dir: { input: "src" } };
       };`,
    );

    const result = runWatchingEngine(
      dir,
      "watch",
      `const rebuilt = once(process, "rebuilt");
       writeFileSync("src/_includes/base.html", "<aside>{{ content }}</aside>");
       await rebuilt;
       console.log(readFileSync("_site/index.html", "utf8"));`,
    );
    expect(result).toContain("<aside><b>Hello</b></aside>");
  });
});

const withReloadSocket = (dir, action, timeout = 5000) =>
  runWatchingEngine(
    dir,
    "serve",
    `const url = new URL(await core.serve(0));
     const socket = new WebSocket("ws://" + url.host);
     await once(socket, "message");
     try {
       ${action}
     } finally {
       socket.close();
     }`,
    timeout,
  );

test.each([
  ['{{ "carousel" | validateBlock }}', "Unknown block: carousel"],
  ["{{ collections.produts }}", "src/index.liquid:1 → collections.produts"],
  ["---\npermalink: ../escape.html\n---", "must stay inside"],
  ["---\npagination: { data: cities, size: 0 }\n---", "positive integer"],
  [
    "---\ntags: navigationLinks\npagination: { data: collections.navigationLinks, size: 1 }\n---",
    "both consumes and publishes collections.navigationLinks",
  ],
  ["---\ndate: not-a-date\n---", "not-a-date"],
  ["---\ndate: [2025]\n---", "Expected a Date or ISO date string"],
  [
    "---\neleventyNavigation: { key: News }\npageLanguage: { code: en }\nentries: [a, b]\npagination: { data: entries, size: 1, addAllPagesToCollections: true }\n---",
    'Duplicate navigation key "News"',
    'collection "navigationLinks"',
  ],
  [
    `---\neleventyComputed:\n  label: '{{ collections.all.size | validateBlock }}'\n---`,
    "Unknown block: 1",
  ],
])(
  "watch reports the source and recovers from %s",
  (invalid, reason, source = "src/index.liquid") => {
    withTempDir("watch-error", (dir) => {
      fs.mkdirSync(path.join(dir, "src"));
      createTempFile(dir, "src/index.liquid", "Ready");
      createTempFile(
        dir,
        ".eleventy.js",
        `import { navigationLinks } from "#collections/navigation.js";
       import { configureCollectionValidation } from "#eleventy/validate-collections.js";
       export default config => {
         configureCollectionValidation(config, ".");
         config.addCollection("navigationLinks", navigationLinks);
         config.addFilter("validateBlock", name => {
           throw new Error("Invalid content", { cause: new Error("Unknown block: " + name) });
         });
         return { dir: { input: "src" } };
       };`,
      );
      const result = withReloadSocket(
        dir,
        `const failure = once(socket, "message");
       writeFileSync("src/index.liquid", ${JSON.stringify(invalid)});
       const [event] = await failure;
       const { type, message } = JSON.parse(event.data);
       console.log(type, message);
       const fixed = once(socket, "message");
       writeFileSync("src/index.liquid", "Fixed");
       await fixed;`,
      );
      expect(result).toContain("eleventy.error");
      expect(result).toContain(source);
      expect(result).toContain(reason);
      expect(readIndex(dir)).toBe("Fixed");
    });
  },
  5000,
);

test.each([
  [
    "another page in the same batch",
    `writeFileSync("other.liquid", "Updated");
     writeFileSync("index.liquid", "---\\ndate: invalid\\n---\\nBroken");`,
    "Updated",
  ],
  [
    "a configuration reload",
    `writeFileSync(".eleventy.js", 'export default config => { config.globalData = { layout: "missing", title: "Reloaded" }; };');`,
    "Reloaded",
  ],
])(
  "fixing only the invalid page also publishes %s",
  (_, edit, expected) => {
    withTempDir("watch-recovery", (dir) => {
      createTempFile(dir, ".eleventy.js", "export default () => {};");
      createTempFile(dir, "index.liquid", "Original");
      createTempFile(
        dir,
        "other.liquid",
        "---\nlayout: false\n---\n{{ title }}",
      );

      const result = withReloadSocket(
        dir,
        `const failure = once(socket, "message");
       ${edit}
       const [event] = await failure;
       console.log(JSON.parse(event.data).type);
       const fixed = once(socket, "message");
       writeFileSync("index.liquid", "---\\nlayout: false\\n---\\nFixed");
       await fixed;`,
      );
      expect(result).toContain("eleventy.error");
      expect(readIndex(dir)).toBe("Fixed");
      expect(
        fs.readFileSync(path.join(dir, "_site/other/index.html"), "utf8"),
      ).toBe(expected);
    });
  },
  5000,
);

const withIsolatedSite = (name, fn) =>
  withTempDir(name, (dir) => {
    const siteDir = path.join(dir, "site");
    fs.mkdirSync(path.join(siteDir, "src"), { recursive: true });
    return fn(siteDir, dir);
  });

test("watch recovers from config delete/restore, a throwing new helper, and external asset and include edits in one session", () => {
  withIsolatedSite("watch-full-recovery", (siteDir, dir) => {
    fs.mkdirSync(path.join(siteDir, "shared-includes"), { recursive: true });
    fs.mkdirSync(path.join(dir, "external-assets"), { recursive: true });

    createTempFile(siteDir, "shared-includes/badge.html", "Badge-v1");
    createTempFile(
      siteDir,
      "src/index.liquid",
      "{{ version }}|{% include 'badge.html' %}",
    );
    createTempFile(dir, "external-assets/note.txt", "asset-v1");
    createTempFile(
      siteDir,
      "package.json",
      JSON.stringify({ type: "module", imports: { "#helper": "./helper.js" } }),
    );
    const makeConfig = (versionExpr, prefix = "") =>
      `${prefix}export default config => {
         config.globalData.version = ${versionExpr};
         config.passthroughCopies = { "../external-assets": "assets" };
         return { dir: { input: "src", includes: "../shared-includes" } };
       };`;
    createTempFile(siteDir, ".eleventy.js", makeConfig('"v1"'));

    const result = withReloadSocket(
      siteDir,
      `const afterEdit = async (edit) => {
         const pending = once(socket, "message");
         edit();
         return JSON.parse((await pending)[0].data);
       };
       const { default: assert } = await import("node:assert/strict");
       assert.equal(core.files.watchTargets.some((t) => t.includes("_site")), false);
       assert.equal(core.files.watchTargets.includes("../external-assets"), true);
       assert.equal(core.files.watchTargets.includes("./shared-includes/"), true);
       assert.equal(readFileSync("_site/index.html", "utf8"), "v1|Badge-v1");
       assert.equal(readFileSync("_site/assets/note.txt", "utf8"), "asset-v1");

       // 1. Delete config -> fail -> restore with new configuration (not stale v1).
       const deleted = await afterEdit(() => unlinkSync(".eleventy.js"));
       assert.equal(deleted.type, "eleventy.error");

       const restored = await afterEdit(() =>
         writeFileSync(".eleventy.js", ${JSON.stringify(makeConfig('"v2"'))}),
       );
       assert.equal(restored.type, "eleventy.reload");
       assert.equal(readFileSync("_site/index.html", "utf8"), "v2|Badge-v1");

       // 2. Import a brand-new throwing helper -> fix ONLY the helper.
       writeFileSync("helper.js", 'export const version = (() => { throw new Error("helper boom"); })();');
       const helperError = await afterEdit(() =>
         writeFileSync(".eleventy.js", ${JSON.stringify(makeConfig("version", 'import { version } from "#helper";\n'))}),
       );
       assert.equal(helperError.type, "eleventy.error");
       assert.match(helperError.message, /helper boom/);

       const helperFixed = await afterEdit(() =>
         writeFileSync("helper.js", 'export const version = "v3";'),
       );
       assert.equal(helperFixed.type, "eleventy.reload");
       assert.equal(readFileSync("_site/index.html", "utf8"), "v3|Badge-v1");

       // 3. Edit external passthrough asset and external includes directory.
       const assetReload = await afterEdit(() =>
         writeFileSync("../external-assets/note.txt", "asset-v2"),
       );
       assert.equal(assetReload.type, "eleventy.reload");
       assert.equal(readFileSync("_site/assets/note.txt", "utf8"), "asset-v2");

       const includeReload = await afterEdit(() =>
         writeFileSync("shared-includes/badge.html", "Badge-v2"),
       );
       assert.equal(includeReload.type, "eleventy.reload");
       assert.equal(readFileSync("_site/index.html", "utf8"), "v3|Badge-v2");
       console.log("ALL_RECOVERED");`,
      12000,
    );
    expect(result).toContain("ALL_RECOVERED");
  });
}, 15000);

test("a permalink cannot overwrite another input, even an unpublished one", () => {
  withTempDir("input-conflict", (dir) => {
    fs.mkdirSync(path.join(dir, "src"));
    createTempFile(dir, "src/a.liquid", "---\npermalink: z.html\n---\nA");
    const original = "---\npermalink: false\n---\nZ";
    createTempFile(dir, "src/z.html", original);
    expect(() =>
      buildWithConfig(
        dir,
        'export default () => ({ dir: { input: "src", output: "src" } });',
      ),
    ).toThrow(/a\.liquid.*overwrite.*z\.html/);
    expect(fs.readFileSync(path.join(dir, "src/z.html"), "utf8")).toBe(
      original,
    );
  });
});

const stylesheetConfig = `
  import { compileString } from "sass";
  export default config => {
    config.stylesheet = {
      name: "css/main",
      cssOnly: file => file.endsWith("/_palette.scss"),
      compile: source => compileString(source, {loadPaths: ["src/css"]}).css,
    };
    return { dir: { input: "src" }, pathPrefix: "/project/" };
  };`;

test("a page cannot overwrite the compiled stylesheet", () => {
  withTempDir("stylesheet-conflict", (dir) => {
    fs.mkdirSync(path.join(dir, "src/css"), { recursive: true });
    createTempFile(dir, "src/css/main.scss", "body { color: red; }");
    createTempFile(
      dir,
      "src/index.md",
      "---\npermalink: /css/main.css\n---\nHello",
    );
    expect(() => buildWithConfig(dir, stylesheetConfig)).toThrow(
      /Output conflict.*main\.scss.*index\.md.*main\.css/,
    );
  });
});

test("a watched partial refreshes the prefixed bundle without rendering pages", () => {
  withTempDir("serve-sass", (dir) => {
    fs.mkdirSync(path.join(dir, "src/css"), { recursive: true });
    createTempFile(dir, "src/css/_palette.scss", "$color: red;");
    createTempFile(
      dir,
      "src/css/main.scss",
      '@use "palette"; body { color: palette.$color; }',
    );
    createTempFile(dir, "src/index.html", "Page");
    createTempFile(dir, ".eleventy.js", stylesheetConfig);
    const result = withReloadSocket(
      dir,
      `writeFileSync("_site/index.html", "Preserved");
       const update = once(socket, "message");
       writeFileSync("src/css/_palette.scss", "$color: blue;");
       const [message] = await update;
       const { subtype, build } = JSON.parse(message.data);
       console.log(JSON.stringify([subtype, build.stylesheets]));`,
    );
    expect(result).toContain('["css",["/project/css/main.css"]]');
    expect(
      fs.readFileSync(path.join(dir, "_site/css/main.css"), "utf8"),
    ).toContain("color: blue");
    expect(readIndex(dir)).toBe("Preserved");
  });
}, 10_000);

test("a watched Sass input used by page data rebuilds HTML and requests a full reload", () => {
  withTempDir("serve-theme", (dir) => {
    fs.mkdirSync(path.join(dir, "src/css"), { recursive: true });
    fs.mkdirSync(path.join(dir, "src/_data"));
    createTempFile(dir, "src/css/main.scss", '@use "theme";');
    createTempFile(dir, "src/css/theme.scss", "body { color: red; }");
    createTempFile(
      dir,
      "src/_data/theme.js",
      `import { readFileSync } from "node:fs";
       export default () => readFileSync("src/css/theme.scss", "utf8");`,
    );
    createTempFile(dir, "src/index.html", "<textarea>{{ theme }}</textarea>");
    createTempFile(dir, ".eleventy.js", stylesheetConfig);
    const result = withReloadSocket(
      dir,
      `const update = once(socket, "message");
       writeFileSync("src/css/theme.scss", "body { color: blue; }");
       const [message] = await update;
       console.log(message.data);`,
    );
    expect(result).toContain('{"type":"eleventy.reload"}');
    expect(readIndex(dir)).toBe("<textarea>body { color: blue; }</textarea>");
    expect(
      fs.readFileSync(path.join(dir, "_site/css/main.css"), "utf8"),
    ).toContain("color: blue");
  });
}, 10_000);

test("live reload targets the published stylesheet under the site prefix", () => {
  withTempDir("serve-css", (dir) => {
    fs.mkdirSync(path.join(dir, "src"));
    createTempFile(dir, "src/style.css", "body { color: red; }");
    createTempFile(
      dir,
      ".eleventy.js",
      `export default config => {
         config.passthroughCopies = { "src/style.css": "assets/site.css" };
         return { dir: { input: "src" }, pathPrefix: "/project/" };
       };`,
    );

    const result = withReloadSocket(
      dir,
      `const update = once(socket, "message");
       writeFileSync("src/style.css", "body { color: blue; }");
       const [message] = await update;
       const { subtype, build } = JSON.parse(message.data);
       console.log(JSON.stringify([subtype, build.stylesheets]));`,
    );
    expect(result).toContain('["css",["/project/assets/site.css"]]');
  });
});

test("paginates a dotted collection name into nested aliases including a short last page", () => {
  withTempDir("batch-pages", (dir) => {
    createTempFile(
      dir,
      "books.liquid",
      `---
pagination:
  data: "collections['books.uk']"
  alias: batch.books
  size: 2
batch:
  label: UK
  details: [{ currency: GBP }]
eleventyComputed:
  "batch.details[0].first": "{{ batch.books | first }}"
permalink: "/batch/{{ pagination.pageNumber }}/"
---
{{ batch.label }} {{ batch.books | join: "," }}:{{ pagination.items.size }}/{{ pagination.pages.size }} {{ batch.details[0].first }} {{ batch.details[0].currency }}`,
    );
    buildWithConfig(
      dir,
      `export default config => {
         config.addCollection("books.uk", () => ["A", "B", "C"]);
       };`,
    );
    const batch = (id) =>
      fs.readFileSync(path.join(dir, "_site/batch", id, "index.html"), "utf8");
    expect(batch("0")).toBe("UK A,B:2/2 A GBP");
    expect(batch("1")).toBe("UK C:1/2 C GBP");
  });
});

test("JS and Liquid consumers see computed dotted array indices, not inherited values", () => {
  withTempDir("computed-index", (dir) => {
    createTempFile(
      dir,
      "index.liquid",
      "{{ summary }}|{{ teaser }}|{{ cards[0].label }}",
    );
    buildWithConfig(
      dir,
      `export default config => {
         config.globalData.cards = [{ label: "Original" }];
         config.globalData.eleventyComputed = {
           summary: data => data.cards[0].label.toUpperCase(),
           teaser: "{{ cards[0].label | downcase }}",
           "cards.0.label": () => "Updated",
         };
       };`,
    );
    expect(readIndex(dir)).toBe("UPDATED|updated|Updated");
  });
});

test("ordinary pages keep computed labels in inherited arrays separate", () => {
  withTempDir("inherited-cards", (dir) => {
    for (const name of ["alpha", "beta"]) {
      createTempFile(dir, `${name}.liquid`, "{{ cards[0].label }}");
    }
    buildWithConfig(
      dir,
      `export default config => {
         config.globalData.cards = [{ label: "original" }];
         config.globalData.eleventyComputed = {
           "cards[0].label": data => data.page.fileSlug,
         };
       };`,
    );
    const label = (name) =>
      fs.readFileSync(path.join(dir, "_site", name, "index.html"), "utf8");
    expect([label("alpha"), label("beta")]).toEqual(["alpha", "beta"]);
  });
});

test("inherited tags publish each paginated body once outside excluded collections", () => {
  withTempDir("paginated-tags", (dir) => {
    createTempFile(
      dir,
      "stories.11tydata.js",
      'export default { tags: ["news"] };',
    );
    createTempFile(
      dir,
      "stories.liquid",
      `---
tags: news,hidden
eleventyExcludeFromCollections: [hidden]
stories: [one, two]
pagination: { data: stories, size: 1, alias: story, addAllPagesToCollections: true }
permalink: "/{{ story }}/"
---
{{ story }}`,
    );
    createTempFile(
      dir,
      "index.liquid",
      "{% for post in collections.news %}{{ post.content }};{% endfor %}{{ collections.hidden.size | default: 0 }}",
    );
    buildWithConfig(dir, "export default () => {};");
    expect(readIndex(dir)).toBe("one;two;0");
  });
});

test("resolves collection bodies through a chain of forward references", () => {
  withTempDir("collection-chain", (dir) => {
    createTempFile(
      dir,
      "a.html",
      "---\ntags: a\n---\nA{{ collections.b[0].content }}",
    );
    createTempFile(
      dir,
      "b.html",
      "---\ntags: b\n---\nB{{ collections.c[0].content }}",
    );
    createTempFile(dir, "c.html", "---\ntags: c\n---\nC");
    buildWithConfig(dir, "export default () => {};");
    expect(fs.readFileSync(path.join(dir, "_site/a/index.html"), "utf8")).toBe(
      "ABC",
    );
  });
});

test("reports a cycle when collection bodies wait on each other", () => {
  withTempDir("collection-cycle", (dir) => {
    createTempFile(
      dir,
      "a.html",
      "---\ntags: a\n---\n{{ collections.b[0].content }}",
    );
    createTempFile(
      dir,
      "b.html",
      "---\ntags: b\n---\n{{ collections.a[0].content }}",
    );
    expect(() => buildWithConfig(dir, "export default () => {};")).toThrow(
      /circular reference in collection content: (?=.*a\.html)(?=.*b\.html)/,
    );
  });
});

test("layouts keep a custom collection's own content for a matching input path", () => {
  withTempDir("custom-summary", (dir) => {
    fs.mkdirSync(path.join(dir, "_includes"));
    createTempFile(
      dir,
      "index.liquid",
      "---\nlayout: summary.html\n---\nStory",
    );
    createTempFile(
      dir,
      "_includes/summary.html",
      "{{ collections.summary[0].templateContent }}: {{ content }}",
    );
    buildWithConfig(
      dir,
      `export default config => {
         config.addCollection("summary", api => api.getAll()
           .map(({ inputPath }) => ({ inputPath, templateContent: "edited" })));
       };`,
    );
    expect(readIndex(dir)).toBe("edited: Story");
  });
});

describe("page dates", () => {
  test.each([
    ["2024-02-29 12:30", "2024-02-29T12:30:00.000Z"],
    ["20240229T003015.1+01", "2024-02-28T23:30:15.100Z"],
    ["2024-12-31T23:45:00,123456-00:30", "2025-01-01T00:15:00.123Z"],
    ["0099-01-02", "0099-01-02T00:00:00.000Z"],
  ])("maps %s to UTC", (value, expected) => {
    expect(parseIsoDate(value, "post.md").toISOString()).toBe(expected);
  });

  test.each([
    "2023-02-29",
    "2024-04-31T23:30-02",
    "2024-03-01T25:00",
  ])("rejects %s rather than rolling it forward", (value) => {
    expect(() => parseIsoDate(value, "post.md")).toThrow(/post\.md/);
  });
});

describe("template rendering", () => {
  const getSite = useSharedSite({
    dataFiles: [
      { filename: "theme.json", data: { color: "blue", size: "large" } },
    ],
    files: [
      ...[
        "style.scss",
        "_partial.scss",
        "design-system-bundle.scss.bak",
        "partial.scss",
      ].map((path) => ({
        path,
        content: ".test { color: ; background: var(--does-not-exist); }",
      })),
      {
        path: "styles.liquid",
        frontmatter: { layout: false },
        content:
          "{% for item in collections.all %}{{ item.inputPath }};{% endfor %}",
      },
      {
        path: "_data/theme.js",
        content: 'export default async () => ({ color: "green" });',
      },
      {
        path: "docs/docs.11tydata.js",
        content: 'export default { trail: ["docs"], label: "Docs" };',
      },
      {
        path: "docs/api/api.11tydata.js",
        content: 'export default { trail: ["api"], label: "API" };',
      },
      {
        path: "docs/api/api.liquid",
        frontmatter: { layout: false },
        content: '{{ trail | join: "/" }}: {{ label }}',
      },
      {
        path: "docs/api/item.11tydata.js",
        content: 'export default { trail: ["item"], label: "Item" };',
      },
      {
        path: "docs/api/item.liquid",
        frontmatter: { layout: false, label: "Detail" },
        content:
          '{{ trail | join: "/" }}: {{ label }} ({{ theme.color }}, {{ theme.size }})',
      },
      {
        path: "summary.liquid",
        frontmatter: {
          layout: false,
          eleventyComputed: {
            summary: "{{ seo | json }}",
            seo: { title: "Hello", openGraph: { label: "{{ name }}" } },
          },
          name: "Berlin",
        },
        content: "{{ summary }}",
      },
      {
        path: "cards.11tydata.js",
        content: `export default {
          eleventyComputed: {
            summary: d => d.cards.map(c => c.label).join(","),
            cards: async () => [{ label: "Hello" }, { label: "Berlin" }],
          },
        };`,
      },
      {
        path: "cards.liquid",
        frontmatter: { layout: false },
        content: "{{ summary }}",
      },
      {
        path: "enumeration.11tydata.js",
        content: `export default {
          eleventyComputed: {
            summary: d => Object.values(d.seo).join(","),
            seo: { title: "Hello" },
          },
        };`,
      },
      {
        path: "enumeration.liquid",
        frontmatter: { layout: false, seo: { category: "News" } },
        content: "{{ summary }}",
      },
      {
        path: "headline.11tydata.js",
        content: `export default {
          eleventyComputed: {
            headline: "{{ seo.title }}: {{ cards[0].label }}",
            seo: () => ({ title: "Hello" }),
            cards: async () => [{ label: "Berlin" }],
          },
        };`,
      },
      {
        path: "headline.liquid",
        frontmatter: { layout: false },
        content: "{{ headline }}",
      },
      {
        path: "pages/implicit.liquid",
        frontmatter: { name: "Implicit", layout: false },
        content: "{{ page.url }}",
      },
      {
        path: "routes.liquid",
        frontmatter: {
          layout: false,
          entries: ["alpha", "beta"],
          pagination: { data: "entries", size: 1, alias: "entry" },
          permalink: "/catalog/{{ entry }}/",
          eleventyComputed: {
            labels: [{ text: "{{ entry }}: {{ page.url }}" }],
          },
        },
        content: "{{ labels[0].text }}",
      },
      {
        path: "example.md",
        frontmatter: {
          layout: false,
          name: "Example",
          snippet: "**{{ name }}**",
        },
        content: '# {{ name }}\n\n{{ snippet | renderContent: "md" }}',
      },
    ],
  });

  test("only the stylesheet bundle is published and Sass sources stay out of collections", () => {
    const site = getSite();
    expect(
      site
        .listOutputFiles()
        .filter((file) => file.endsWith(".css") && !file.startsWith("assets/")),
    ).toEqual(["css/design-system-bundle.css"]);
    const members = site.getOutput("styles/index.html");
    expect(members).toContain("docs/api/item.liquid");
    expect(members).not.toContain(".scss");
  });

  test("inherits parent data and applies a same-name directory file once", () => {
    expect(getSite().getOutput("docs/api/index.html").trim()).toBe(
      "docs/api: API",
    );
  });

  test("merges JS over JSON and front matter over the page sidecar", () => {
    expect(getSite().getOutput("docs/api/item/index.html").trim()).toBe(
      "docs/api/item: Detail (green, large)",
    );
  });

  test("computed includes read later fields from the page", () => {
    withTempDir("computed-include", (dir) => {
      fs.mkdirSync(path.join(dir, "_includes"));
      createTempFile(dir, "_includes/part.html", "{{ title | upcase }}");
      createTempFile(
        dir,
        "index.liquid",
        `---
eleventyComputed:
  summary: '{% include "part.html" %}'
  title: Hello
---
{{ summary }}|{{ title }}`,
      );
      buildWithConfig(dir, "export default () => {};");
      expect(readIndex(dir).trim()).toBe("HELLO|Hello");
    });
  });

  test("dynamic Liquid reads wait for the selector and only the selected field", () => {
    withTempDir("computed-lookup", (dir) => {
      createTempFile(
        dir,
        "index.liquid",
        `---
eleventyComputed:
  summary: "{{ seo[field] }}"
  field: title
  seo:
    teaser: "{{ summary | upcase }}"
    title: Hello
---
{{ summary }}|{{ seo.teaser }}`,
      );
      buildWithConfig(dir, "export default () => {};");
      expect(readIndex(dir).trim()).toBe("Hello|HELLO");
    });
  });

  test("an authored permalink waits for computed fields and filter arguments", () => {
    withTempDir("computed-route", (dir) => {
      createTempFile(dir, "index.liquid", "Home");
      createTempFile(
        dir,
        "post.liquid",
        `---
title: HELLO
permalink: /{{ slug }}/
eleventyComputed:
  slug: "{{ title | downcase }}"
---
{{ page.url }}:{{ page.outputPath }}`,
      );
      createTempFile(
        dir,
        "other.liquid",
        `---
permalink: '/{{ "post-" | append: suffix }}/'
eleventyComputed:
  suffix: "second"
---
{{ page.url }}`,
      );
      buildWithConfig(dir, "export default () => ({});");
      const readRouteOutput = (slug) =>
        fs.readFileSync(path.join(dir, "_site", slug, "index.html"), "utf8");
      expect(readIndex(dir)).toBe("Home");
      expect(readRouteOutput("hello")).toBe("/hello/:./_site/hello/index.html");
      expect(readRouteOutput("post-second")).toBe("/post-second/");
    });
  });

  test("JS can map an array returned by a later async field", () => {
    expect(getSite().getOutput("cards/index.html").trim()).toBe("Hello,Berlin");
  });

  test("JS enumeration includes inherited and computed object fields", () => {
    expect(getSite().getOutput("enumeration/index.html").trim()).toBe(
      "News,Hello",
    );
  });

  test("a whole-object Liquid read waits for all computed descendants", () => {
    expect(JSON.parse(getSite().getOutput("summary/index.html"))).toEqual({
      title: "Hello",
      openGraph: { label: "Berlin" },
    });
  });

  test("Liquid fields wait for the computed objects and arrays they read", () => {
    expect(getSite().getOutput("headline/index.html").trim()).toBe(
      "Hello: Berlin",
    );
  });

  test("uses the computed permalink before resolving the page URL", () => {
    const site = getSite();
    expect(site.getOutput("implicit/index.html").trim()).toBe("/implicit/");
  });

  test("each pagination alias determines its own URL and output", () => {
    const site = getSite();
    expect(site.getOutput("catalog/alpha/index.html").trim()).toBe(
      "alpha: /catalog/alpha/",
    );
    expect(site.getOutput("catalog/beta/index.html").trim()).toBe(
      "beta: /catalog/beta/",
    );
  });

  test("evaluates Liquid before rendering a Markdown file", async () => {
    const doc = await getSite().getDoc("example/index.html");
    expect(doc.querySelector("h1").textContent).toBe("Example");
  });

  test("leaves Liquid literal in explicitly rendered Markdown", async () => {
    const doc = await getSite().getDoc("example/index.html");
    expect(doc.querySelector("strong").textContent).toBe("{{ name }}");
  });
});

// Adapted from Eleventy's ComputedDataTest and TemplatePermalinkTest (engine/LICENSE).
describe("Chobble engine", () => {
  const compute = (page, fields) =>
    resolveComputed(page, new Map(Object.entries(fields)));

  test("computed values can depend on a later indexed field", async () => {
    const page = { city: "Berlin" };
    await compute(page, {
      heading: (data) => `Welcome to ${data.places[0].name}`,
      "places[0].name": (data) => data.city.toUpperCase(),
    });
    expect(page.heading).toBe("Welcome to BERLIN");
    expect(page.places).toEqual([{ name: "BERLIN" }]);
  });

  test("distinguishes a quoted dotted key from a nested field", async () => {
    const page = { labels: { "a.b": "old", a: { b: "old" } } };
    await compute(page, {
      summary: (data) => `${data.labels["a.b"]}/${data.labels.a.b}`,
      "labels['a.b']": () => "single",
      "labels.a.b": () => "nested",
    });
    expect(page.summary).toBe("single/nested");
  });

  test("returned branches see later writes even when nested in a new result", async () => {
    const page = { city: "Berlin", seo: { title: "Original" } };
    await compute(page, {
      summary: (data) => data.seo,
      cards: async (data) => [{ meta: data.seo }],
      "seo.title": (data) => data.city.toUpperCase(),
    });
    expect([page.summary.title, page.cards[0].meta.title]).toEqual([
      "BERLIN",
      "BERLIN",
    ]);
  });

  test("enumerates a computed object that had no authored fields", async () => {
    const page = { city: "Berlin" };
    await compute(page, {
      summary: (data) => Object.values(data.seo).join(","),
      "seo.title": (data) => `Hello ${data.city}`,
    });
    expect(page.summary).toBe("Hello Berlin");
  });

  const cardSummary = (data) => data.cards.map((card) => card.title).join(",");

  test("map waits for computed indices that extend an authored array", async () => {
    const page = { cards: [] };
    await compute(page, {
      summary: cardSummary,
      "cards[0].title": () => "Hello",
      "cards[2]": () => ({ title: "World" }),
    });
    expect(page.summary).toBe("Hello,,World");
  });

  test("length can feed an in-bounds edit without a dependency cycle", async () => {
    const page = { cards: [{}] };
    await compute(page, {
      count: (data) => data.cards.length,
      "cards[0].label": (data) => `1 of ${data.count}`,
    });
    expect(page.cards[0].label).toBe("1 of 1");
  });

  test("resumes a JS array consumer after its collection is populated", async () => {
    const page = { collections: {} };
    const finish = await compute(page, {
      summary: cardSummary,
      cards: (data) => data.collections.news,
    });
    page.collections.news = [{ title: "Published" }];
    await finish();
    expect(page.summary).toBe("Published");
  });

  test("a real error from a computed consumer survives dependency resolution", async () => {
    await expect(
      compute({}, { summary: cardSummary, cards: () => false }),
    ).rejects.toThrow(/map is not a function/);
  });

  test("reports a computed dependency cycle instead of replaying it indefinitely", async () => {
    await expect(
      compute(
        {},
        { headline: (data) => data.title, title: (data) => data.headline },
      ),
    ).rejects.toThrow(/headline -> title -> headline/);
  });

  test("resolves async computed fields declared after their consumers", async () => {
    const page = { name: "Berlin" };
    await compute(page, {
      heading: async (data) => `Welcome to ${data.title}`,
      title: async (data) => data.name.toUpperCase(),
    });
    expect(page.heading).toBe("Welcome to BERLIN");
  });

  test.each([
    [".", "index", undefined, "/", "index.html"],
    ["guide/", "guide", undefined, "/guide/", "guide/index.html"],
    ["news", "index", "2", "/news/2/", "news/2/index.html"],
  ])("publishes %s/%s at its clean URL", (dir, name, part, url, file) => {
    const link = defaultPermalink(dir, name, part);
    expect(outputLocations(link, "_site")).toEqual({
      url,
      outputPath: `./_site/${file}`,
    });
  });

  test("collection-only items have neither a URL nor an output file", () => {
    expect(outputLocations(false, "_site")).toEqual({
      url: false,
      outputPath: false,
    });
  });

  test("rejects a permalink that escapes the output directory", () => {
    expect(() => outputLocations("../outside.html", "_site")).toThrow(
      /inside the output directory/,
    );
    expect(() => outputLocations(".", "_site")).toThrow(
      /inside the output directory/,
    );
  });

  const expectRejectedBuildWithoutEscape = (
    name,
    files,
    configSource,
    pattern,
  ) =>
    withIsolatedSite(name, (siteDir, dir) => {
      for (const [file, content] of Object.entries(files)) {
        createTempFile(siteDir, file, content);
      }
      expect(() => buildWithConfig(siteDir, configSource)).toThrow(pattern);
      for (const target of [
        path.join(siteDir, "escaped.html"),
        path.join(dir, "escaped.html"),
        path.join(siteDir, "_site/good/index.html"),
      ]) {
        expect(fs.existsSync(target)).toBe(false);
      }
    });

  test.each([
    [
      "dotted page.outputPath",
      'eleventyComputed:\n  "page.outputPath": "../escaped.html"',
      /reserved template data: page\.outputPath/,
    ],
    [
      "dotted page.url",
      'eleventyComputed:\n  "page.url": "/spoofed/"',
      /reserved template data: page\.url/,
    ],
    [
      "bracketed page.outputPath",
      'eleventyComputed:\n  "page[\'outputPath\']": "../escaped.html"',
      /reserved template data: page\.outputPath/,
    ],
    [
      "nested bracketed page.outputPath",
      'eleventyComputed:\n  page:\n    "[\'outputPath\']": "../escaped.html"',
      /reserved template data: page\.outputPath/,
    ],
    [
      "nested page.url child",
      'eleventyComputed:\n  page:\n    url:\n      extra: "x"',
      /reserved template data: page\.url/,
    ],
    [
      "dotted page.date",
      'eleventyComputed:\n  "page.date": "2020-01-01"',
      /reserved template data: page\.date/,
    ],
    [
      "scalar page replacement",
      'eleventyComputed:\n  page: "nope"',
      /reserved template data: page/,
    ],
    [
      "dotted collections entry",
      'eleventyComputed:\n  "collections.all": []',
      /reserved template data: collections/,
    ],
    [
      "bracketed collections entry",
      "eleventyComputed:\n  \"collections['news']\": []",
      /reserved template data: collections/,
    ],
    [
      "dotted content property",
      'eleventyComputed:\n  "content.body": "hijack"',
      /reserved template data: content/,
    ],
    [
      "computed templateEngineOverride",
      'eleventyComputed:\n  templateEngineOverride: "md"',
      /Unsupported templateEngineOverride/,
    ],
    [
      "reserved pagination alias",
      'items: ["../escaped.html"]\npagination:\n  data: items\n  size: 1\n  alias: page.outputPath',
      /reserved template data: page\.outputPath/,
    ],
  ])("rejects %s before writing any output", (_label, frontMatter, pattern) => {
    expectRejectedBuildWithoutEscape(
      "reserved-computed",
      { "src/index.liquid": `---\n${frontMatter}\n---\nHello` },
      'export default () => ({ dir: { input: "src" } });',
      pattern,
    );
  });

  test("retains custom nested page fields, arrays, literal keys and computed permalink: false", () => {
    withTempDir("valid-computed", (dir) => {
      fs.mkdirSync(path.join(dir, "src"), { recursive: true });
      createTempFile(
        dir,
        "src/index.liquid",
        `---
"page.url": original-literal
cards:
  - { title: One }
eleventyComputed:
  "page.custom": "Custom"
  page:
    meta:
      tag: "Nested"
  "page.url": "updated-literal"
  "cards[0].title": "Two"
---
{{ page.url }}|{{ page.custom }}|{{ page.meta.tag }}|{{ cards[0].title }}|{{ ["page.url"] }}`,
      );
      createTempFile(
        dir,
        "src/hidden.liquid",
        "---\neleventyComputed:\n  permalink: false\n---\nDraft",
      );
      buildWithConfig(dir, 'export default () => ({ dir: { input: "src" } });');
      expect(fs.readFileSync(path.join(dir, "_site/index.html"), "utf8")).toBe(
        "/|Custom|Nested|Two|updated-literal",
      );
      expect(fs.existsSync(path.join(dir, "_site/hidden/index.html"))).toBe(
        false,
      );
    });
  });

  test("enforces output containment before writing when page.outputPath is mutated directly", () => {
    expectRejectedBuildWithoutEscape(
      "output-boundary",
      { "src/good.liquid": "Good", "src/bad.liquid": "Bad" },
      `export default config => {
         config.globalData.eleventyComputed = {
           mutated: data => {
             if (data.page.fileSlug === "bad") {
               data.page.outputPath = "../escaped.html";
             }
             return "ok";
           },
         };
         return { dir: { input: "src" } };
       };`,
      /must stay inside/,
    );
  });

  test("keeps navigation hasSearch true for an excluded-but-published /search/ page and false when unpublished", () => {
    withTempDir("excluded-search", (dir) => {
      const navConfig = `import { navigationLinks } from "#collections/navigation.js";
        export default config => {
          config.addCollection("navigationLinks", navigationLinks);
          return { dir: { input: "src" } };
        };`;
      fs.mkdirSync(path.join(dir, "src"));
      createTempFile(
        dir,
        "src/search.liquid",
        "---\npermalink: /search/\neleventyExcludeFromCollections: true\n---\nSearch",
      );
      createTempFile(
        dir,
        "src/index.liquid",
        "{{ collections.navigationLinks.hasSearch }}|{{ collections.all.size }}",
      );
      buildWithConfig(dir, navConfig);
      expect(readIndex(dir)).toBe("true|1");
      expect(
        fs.readFileSync(path.join(dir, "_site/search/index.html"), "utf8"),
      ).toBe("Search");

      createTempFile(
        dir,
        "src/search.liquid",
        "---\npermalink: false\neleventyExcludeFromCollections: true\n---\nSearch",
      );
      buildWithConfig(dir, navConfig);
      expect(readIndex(dir)).toBe("false|1");
    });
  });
});
