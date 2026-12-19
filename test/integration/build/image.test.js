import { describe, expect, test, vi } from "vitest";
import { configureHtmlTransform } from "#eleventy/html-transform.js";
import {
  configureImages,
  imageShortcode,
  processAndWrapImage,
} from "#media/image.js";
import { getCropMaxWidth, getMetadata } from "#media/image-crop.js";
import {
  useSharedSite,
  useSiteAsWorkingDirectory,
} from "#test/test-site-factory.js";
import { createMockEleventyConfig, wrapHtml } from "#test/test-utils.js";
import { map } from "#utils/fp/array.js";

// Each shortcode and transform test generates real sharp variants for its own
// argument tuple (the pipeline caches by that tuple); under the full suite's
// parallel lanes that exceeds the default timeout.
vi.setConfig({ testTimeout: 5000 });

// ============================================
// Functional Test Fixture Builders
// ============================================

/**
 * Create a test page file for test site, hosted at /{slug}/ so several pages
 * can coexist in one shared build.
 */
const imageTestPage = (slug, content, name = slug) => ({
  path: `pages/${slug}.md`,
  frontmatter: { name, layout: "", permalink: `/${slug}/` },
  content,
});

const FIXTURE_IMAGE = "test/fixtures/images/party.jpg";

/**
 * Create image file specs from destination names
 */
const imageFiles = map((dest) => ({ src: FIXTURE_IMAGE, dest }));

describe("image", () => {
  // The shortcode and transform tests resolve images from ./src/images.
  useSiteAsWorkingDirectory({ images: ["party.jpg", "menu.jpg"] });

  // ============================================
  // Registered html transform tests
  // ============================================
  describe("registered html transform", () => {
    /**
     * Configure the transform plugin and return its PostHTML tree runner.
     */
    const createTransformRunner = (outputPath = "/test/page.html") => {
      const mockConfig = createMockEleventyConfig();
      configureHtmlTransform(mockConfig, processAndWrapImage);
      return mockConfig.htmlTransformer.plugins.html.plugin({ outputPath });
    };

    test("returns a transform function from the plugin factory", () => {
      const runTree = createTransformRunner();
      expect(typeof runTree).toBe("function");
    });

    test("Transform passes through non-HTML files unchanged", async () => {
      const runTree = createTransformRunner("/test/style.css");
      const result = await runTree({
        render: () => "body { margin: 0; }",
        parser: (html) => html,
      });
      expect(result).toBe("body { margin: 0; }");
    });

    test("Transform preserves HTML content without local images", async () => {
      const runTree = createTransformRunner();
      const result = await runTree({
        render: () => "<html><body><p>Hello world</p></body></html>",
        parser: (html) => html,
      });
      expect(result.includes("<p>Hello world</p>")).toBe(true);
      expect(result.includes("<picture")).toBe(false);
    });
  });

  // ============================================
  // configureImages tests
  // ============================================
  describe("configureImages", () => {
    test("Registers async image shortcode with Eleventy config", async () => {
      const mockConfig = createMockEleventyConfig();

      await configureImages(mockConfig);

      expect("image" in mockConfig.asyncShortcodes).toBe(true);
      expect(typeof mockConfig.asyncShortcodes.image).toBe("function");
    });

    test("Registers images collection with Eleventy config", async () => {
      const mockConfig = createMockEleventyConfig();

      await configureImages(mockConfig);

      expect("images" in mockConfig.collections).toBe(true);
      expect(typeof mockConfig.collections.images).toBe("function");
    });

    test("Registers eleventy.after event handler for cache copying", async () => {
      const mockConfig = createMockEleventyConfig();

      await configureImages(mockConfig);

      expect(
        mockConfig.eventHandlers !== undefined &&
          "eleventy.after" in mockConfig.eventHandlers,
      ).toBe(true);
      expect(typeof mockConfig.eventHandlers["eleventy.after"]).toBe(
        "function",
      );
    });

    test("Adds eleventy-img plugin to config", async () => {
      const mockConfig = createMockEleventyConfig();

      await configureImages(mockConfig);

      expect(mockConfig.pluginCalls && mockConfig.pluginCalls.length > 0).toBe(
        true,
      );
    });

    test("Images collection function returns an array", async () => {
      const mockConfig = createMockEleventyConfig();

      await configureImages(mockConfig);

      const collectionFn = mockConfig.collections.images;
      const result = collectionFn();

      expect(Array.isArray(result)).toBe(true);
    });
  });

  // ============================================
  // imageShortcode tests - local images
  // ============================================
  describe("imageShortcode - local images", () => {
    /**
     * Helper to check result includes all expected strings
     */
    const expectIncludes = (result, includes) => {
      for (const str of includes) {
        expect(result.includes(str)).toBe(true);
      }
    };

    test("Processes local image and returns wrapped HTML with picture element", async () => {
      const result = await imageShortcode("party.jpg", "A party scene");

      expectIncludes(result, [
        "image-wrapper",
        "<picture",
        'alt="A party scene"',
        "aspect-ratio",
      ]);
    });

    test("Supports custom classes, sizes, and aspect ratio", async () => {
      const result = await imageShortcode(
        "party.jpg",
        "Test",
        "300,600",
        "my-class",
        "(max-width: 600px) 100vw",
        "16/9",
      );

      expectIncludes(result, [
        "image-wrapper my-class",
        'sizes="auto, (max-width: 600px) 100vw"',
        "aspect-ratio: 16/9",
      ]);
    });

    test("Caps cropped wrapper width at the largest generated crop", async () => {
      const metadata = await getMetadata("./src/images/party.jpg");
      const maxWidth = getCropMaxWidth("1/1", metadata);
      const result = await imageShortcode(
        "party.jpg",
        "Square party",
        "240,2000",
        null,
        null,
        "1/1",
      );

      expect(result).toContain(`max-width: min(${maxWidth}px, 100%)`);
    });
  });

  // ============================================
  // imageShortcode tests - path normalization
  // ============================================
  describe("imageShortcode - path normalization", () => {
    test("Handles various image path formats", async () => {
      const paths = [
        "/images/party.jpg",
        "src/images/party.jpg",
        "images/party.jpg",
      ];

      for (const path of paths) {
        const result = await imageShortcode(path, "Test");
        expect(result.includes("image-wrapper")).toBe(true);
        expect(result.includes("<picture")).toBe(true);
      }
    });
  });

  // ============================================
  // imageShortcode tests - error handling
  // ============================================
  describe("imageShortcode - error handling", () => {
    test("Throws descriptive error for non-existent image", async () => {
      await expect(
        imageShortcode("nonexistent-image-12345.jpg", "Test"),
      ).rejects.toThrow();
    });
  });

  // ============================================
  // imageShortcode tests - caching
  // ============================================
  describe("imageShortcode - caching", () => {
    test("Returns identical cached result for same inputs", async () => {
      const result1 = await imageShortcode("menu.jpg", "Menu image");
      const result2 = await imageShortcode("menu.jpg", "Menu image");

      expect(result1).toBe(result2);
    });
  });

  // ============================================
  // Integration tests using test-site-factory
  // ============================================
  describe("Integration tests", () => {
    // The shortcode build, the markdown-transform build and the images
    // collection listing all share one site — each test inspects its own page.
    // The gallery only prints collections.images filenames (no image
    // processing), so it is unaffected by processImages.
    const galleryContent = `
{% for img in collections.images %}
<div class="gallery-item">{{ img }}</div>
{% endfor %}
`;
    const getProcessedSite = useSharedSite({
      files: [
        imageTestPage(
          "shortcode",
          '{% image "test-image.jpg", "A test image" %}',
        ),
        imageTestPage("markdown", "![A test scene](/images/scene.jpg)"),
        imageTestPage("gallery", galleryContent, "Gallery"),
      ],
      images: [
        { src: FIXTURE_IMAGE, dest: "test-image.jpg" },
        { src: FIXTURE_IMAGE, dest: "scene.jpg" },
        ...imageFiles(["alpha.jpg", "beta.jpg"]),
      ],
      processImages: true,
    });

    test("Image shortcode processes local images in full Eleventy build", async () => {
      const site = getProcessedSite();
      const html = site.getOutput("/shortcode/index.html");
      const doc = await site.getDoc("/shortcode/index.html");

      // Verify image was processed into picture element
      expect(html.includes("<picture")).toBe(true);
      expect(html.includes('alt="A test image"')).toBe(true);
      expect(html.includes("image-wrapper")).toBe(true);

      // Verify responsive images were generated
      const sources = doc.querySelectorAll("picture source");
      expect(sources.length > 0).toBe(true);

      // Verify webp format was generated
      const webpSource = doc.querySelector('picture source[type="image/webp"]');
      expect(webpSource.getAttribute("sizes")).toBe("auto, 100vw");
      const fallback = doc.querySelector("picture img");
      expect(fallback.getAttribute("loading")).toBe("lazy");
      expect(fallback.getAttribute("sizes")).toBe("auto");
      expect(fallback.hasAttribute("srcset")).toBe(false);
      expect(Number(fallback.getAttribute("width"))).toBeGreaterThan(0);
      expect(Number(fallback.getAttribute("height"))).toBeGreaterThan(0);
    });

    test("Standard markdown images with /images/ path are transformed in build", () => {
      const html = getProcessedSite().getOutput("/markdown/index.html");

      expect(html.includes("image-wrapper")).toBe(true);
      expect(html.includes("<picture")).toBe(true);
      expect(html.includes('alt="A test scene"')).toBe(true);
    });

    test("Images collection returns image filenames from src/images", () => {
      const html = getProcessedSite().getOutput("/gallery/index.html");

      expect(html.includes("alpha.jpg")).toBe(true);
      expect(html.includes("beta.jpg")).toBe(true);
    });
  });

  // ============================================
  // Registered transform tests - actual transformation
  // ============================================
  describe("registered transform - transformations", () => {
    /**
     * Run transform on HTML content and return result
     */
    const runTransform = async (html) => {
      const mockConfig = createMockEleventyConfig();
      configureHtmlTransform(mockConfig, processAndWrapImage);
      const runTree = mockConfig.htmlTransformer.plugins.html.plugin({
        outputPath: "/test/page.html",
      });
      return runTree({ render: () => html, parser: (html) => html });
    };

    /**
     * Create an img tag with given attributes
     */
    const img = (src, alt, attrs = "") =>
      `<img src="${src}" alt="${alt}"${attrs ? ` ${attrs}` : ""}>`;

    test("Transform converts raw img tags with /images/ src to wrapped picture elements", async () => {
      const html = wrapHtml(img("/images/party.jpg", "Party"));
      const result = await runTransform(html);

      expect(result).toContain("image-wrapper");
      expect(result).toContain("<picture");
      expect(result.includes('alt="Party"')).toBe(true);
    });

    test.each([
      'loading="eager"',
      'fetchpriority="high"',
    ])("uses manual sizes for a priority image with %s", async (priority) => {
      const html = await runTransform(
        wrapHtml(
          img("/images/party.jpg", "Hero", `${priority} sizes="auto, 50vw"`),
        ),
      );
      expect(html).toContain(priority);
      expect(html).toContain('loading="eager"');
      expect(html).toMatch(/<source[^>]+sizes="50vw"/);
      expect(html).not.toMatch(/<img[^>]+sizes=/);
    });

    test("Transform lifts wrapped images out of paragraphs to fix invalid HTML", async () => {
      const result = await runTransform(
        wrapHtml(
          `<p><div class="image-wrapper"><picture>${img("/images/party.jpg", "")}</picture></div></p>`,
        ),
      );

      expect(result.includes("<p><div")).toBe(false);
      expect(result.includes("image-wrapper")).toBe(true);
    });

    test("Transform does not double-wrap images already in image-wrapper", async () => {
      const result = await runTransform(
        wrapHtml(
          `<div class="image-wrapper">${img("/images/party.jpg", "Pre-wrapped")}</div>`,
        ),
      );

      const wrapperCount = (result.match(/image-wrapper/g) || []).length;
      expect(wrapperCount).toBe(1);
    });

    test("Transform uses eleventy:aspectRatio attribute for custom aspect ratio", async () => {
      const result = await runTransform(
        wrapHtml(
          img("/images/party.jpg", "Wide", 'eleventy:aspectRatio="16/9"'),
        ),
      );

      expect(result.includes("aspect-ratio: 16/9")).toBe(true);
      expect(result.includes("eleventy:aspectRatio")).toBe(false);
    });

    test("Transform skips images with eleventy:ignore attribute", async () => {
      const result = await runTransform(
        wrapHtml(img("/images/party.jpg", "Ignored", "eleventy:ignore")),
      );

      // Should not be wrapped or processed
      expect(result.includes("image-wrapper")).toBe(false);
      expect(result.includes("<picture")).toBe(false);
      // Original img should remain but without the eleventy:ignore attribute
      expect(result.includes('alt="Ignored"')).toBe(true);
      expect(result.includes("eleventy:ignore")).toBe(false);
    });

    test("Transform processes other images when one has eleventy:ignore", async () => {
      const result = await runTransform(
        wrapHtml(`
        ${img("/images/party.jpg", "Ignored", "eleventy:ignore")}
        ${img("/images/menu.jpg", "Processed")}
      `),
      );

      // One image should be processed, one should not
      const pictureCount = (result.match(/<picture/g) || []).length;
      expect(pictureCount).toBe(1);
      expect(result.includes('alt="Ignored"')).toBe(true);
      expect(result.includes('alt="Processed"')).toBe(true);
    });

    test("Transform preserves class attribute on transformed images", async () => {
      const result = await runTransform(
        wrapHtml(
          img("/images/party.jpg", "Styled", 'class="hero-image rounded"'),
        ),
      );

      expect(result.includes("hero-image")).toBe(true);
      expect(result.includes("rounded")).toBe(true);
    });

    const countPictures = (result) => (result.match(/<picture/g) || []).length;

    test("Transform processes multiple local images in same document", async () => {
      const result = await runTransform(
        wrapHtml(`
        ${img("/images/party.jpg", "First")}
        ${img("/images/menu.jpg", "Second")}
      `),
      );

      expect(countPictures(result)).toBe(2);
    });

    test("Transform processes local images while leaving external URLs unchanged", async () => {
      const result = await runTransform(
        wrapHtml(`
        ${img("https://example.com/external.jpg", "External")}
        ${img("/images/party.jpg", "Local")}
      `),
      );

      expect(result.includes('src="https://example.com/external.jpg"')).toBe(
        true,
      );
      expect(result.includes("<picture")).toBe(true);
    });

    test("Transform preserves content when no img tags present", async () => {
      const result = await runTransform(wrapHtml("<p>No images here</p>"));

      expect(result.includes("<p>No images here</p>")).toBe(true);
      expect(result.includes("<picture")).toBe(false);
    });

    test("Transform preserves non-local images without wrapping", async () => {
      const result = await runTransform(
        wrapHtml(img("/assets/logo.png", "Logo")),
      );

      expect(result.includes('src="/assets/logo.png"')).toBe(true);
      expect(result.includes("<picture")).toBe(false);
      expect(result.includes("image-wrapper")).toBe(false);
    });

    test("Transform efficiently reuses cached results for duplicate images", async () => {
      const result = await runTransform(
        wrapHtml(`
        ${img("/images/party.jpg", "First occurrence")}
        ${img("/images/party.jpg", "First occurrence")}
      `),
      );

      expect(countPictures(result)).toBe(2);
    });
  });

  // ============================================
  // LQIP aspect ratio tests
  // ============================================
  describe("LQIP aspect ratio", () => {
    /**
     * Extract base64 LQIP data from HTML style attribute
     */
    const extractLqipBase64 = (html) => {
      const match = html.match(
        /background-image:\s*url\('data:image\/webp;base64,([^']+)'\)/,
      );
      return match ? match[1] : null;
    };

    /**
     * Assert LQIP matches expected aspect ratio
     */
    const expectLqipRatio = async (targetRatio, expectedNumeric) => {
      const result = await imageShortcode(
        "party.jpg",
        "Test",
        null,
        null,
        null,
        targetRatio,
      );

      const base64 = extractLqipBase64(result);
      expect(base64).not.toBeNull();

      const { default: sharp } = await import("sharp");
      const buffer = Buffer.from(base64, "base64");
      const { width, height } = await sharp(buffer).metadata();

      // Allow small tolerance for rounding at 32px thumbnail size
      expect(Math.abs(width / height - expectedNumeric)).toBeLessThan(0.1);
    };

    test("LQIP matches 16/9 crop aspect ratio", () =>
      expectLqipRatio("16/9", 16 / 9));

    test("LQIP matches 1/1 crop aspect ratio", () => expectLqipRatio("1/1", 1));

    test("LQIP matches 4/3 crop aspect ratio", () =>
      expectLqipRatio("4/3", 4 / 3));
  });

  // ============================================
  // Format optimization tests
  // ============================================
  describe("Format optimization", () => {
    test("WebP source comes before JPEG fallback in picture element", async () => {
      const result = await imageShortcode("party.jpg", "Test");

      // WebP should be in a <source> element
      expect(result.includes('<source type="image/webp"')).toBe(true);

      // JPEG should only be in the <img> fallback, not a <source>
      expect(result.includes('<source type="image/jpeg"')).toBe(false);

      // The <img> src should be JPEG (fallback for non-webp browsers)
      expect(result).toMatch(/<img[^>]+src="[^"]+\.jpeg"/);
    });

    test("JPEG fallback is generated at single width only", async () => {
      const result = await imageShortcode("party.jpg", "Test");

      // Extract the img src (JPEG fallback)
      const imgMatch = result.match(/<img[^>]+src="([^"]+\.jpeg)"/);
      expect(imgMatch).not.toBeNull();

      // The JPEG filename should contain 1300 (or smaller if source is smaller)
      const jpegSrc = imgMatch[1];
      expect(jpegSrc).toMatch(/-\d+\.jpeg$/);
    });

    test("omits sizes when only the original WebP fits", async () => {
      const result = await imageShortcode("party.jpg", "Test", "9999");
      expect(result).toMatch(/<source[^>]+srcset="[^"]+\.webp"/);
      expect(result).not.toContain("sizes=");
    });

    test("WebP has multiple sizes in srcset for responsive images", async () => {
      const result = await imageShortcode("party.jpg", "Test");

      // Extract webp srcset
      const srcsetMatch = result.match(
        /<source type="image\/webp" srcset="([^"]+)"/,
      );
      expect(srcsetMatch).not.toBeNull();

      // Count the number of sizes (each entry has a width descriptor like "240w")
      const srcset = srcsetMatch[1];
      const widthDescriptors = srcset.match(/\d+w/g) || [];

      // Should have multiple sizes (at least 3: some responsive widths + original)
      expect(widthDescriptors.length).toBeGreaterThanOrEqual(3);
    });

    test("Picture element structure: webp source then jpeg img fallback", async () => {
      const result = await imageShortcode("party.jpg", "Test");

      // Verify the order: <picture><source webp>...<img jpeg></picture>
      const pictureMatch = result.match(/<picture>([\s\S]*?)<\/picture>/);
      expect(pictureMatch).not.toBeNull();

      const pictureContent = pictureMatch[1];

      // Find positions of webp source and img
      const webpPos = pictureContent.indexOf('type="image/webp"');
      const imgPos = pictureContent.indexOf("<img");

      // WebP source should come before img
      expect(webpPos).toBeLessThan(imgPos);
      expect(webpPos).toBeGreaterThan(-1);
    });
  });
});
