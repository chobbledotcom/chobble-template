// @vitest-environment node
import { EventEmitter, once } from "node:events";
import { readFileSync, statSync, utimesSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { join } from "node:path";
import image, { generateHTML, setupLogger } from "@chobble/image";
import { describe, expect, test, vi } from "vitest";
import { getCropImageOptions, getSharp } from "#media/image-crop.js";
import { DEFAULT_IMAGE_OPTIONS } from "#media/image-utils.js";
import { withChdirAsync, withTempDirAsync } from "#test/test-utils.js";

// Adapted from 11ty/image's test.js and test-markup.js (image/LICENSE).
const withRaster = (run, orientation = 1) =>
  withTempDirAsync("image-raster", async (outputDir) => {
    const sharp = await getSharp();
    const src = join(outputDir, "photo.jpg");
    await sharp({
      create: { width: 128, height: 64, channels: 3, background: "red" },
    })
      .withMetadata({ orientation })
      .toFile(src);
    return run(src, outputDir, sharp);
  });

describe("Chobble Image", () => {
  test.each([
    [
      [130, "40", 40],
      [40, 128],
    ],
    [[120, 130], [120]],
    [
      [120, "auto", 130],
      [120, 128],
    ],
  ])("caps and deduplicates raster widths %j", (widths, expected) =>
    withRaster(async (src, outputDir) => {
      const { webp } = await image(src, {
        outputDir,
        widths,
        formats: ["webp"],
      });
      expect(webp.map((entry) => entry.width)).toEqual(expected);
    }));

  test("orients both metadata and output pixels before sizing (#132)", () =>
    withRaster(async (src, outputDir, sharp) => {
      const { jpeg } = await image(src, {
        outputDir,
        widths: [40],
        formats: ["jpeg"],
      });
      const dimensions = { width: 40, height: 80 };
      expect(jpeg[0]).toMatchObject(dimensions);
      expect(await sharp(jpeg[0].outputPath).metadata()).toMatchObject(
        dimensions,
      );
    }, 6));

  test("allows SVG inputs to scale above their intrinsic size (#32)", () =>
    withTempDirAsync("image-svg", async (outputDir) => {
      const src = join(outputDir, "icon.svg");
      writeFileSync(
        src,
        '<svg xmlns="http://www.w3.org/2000/svg" width="16" height="8"><rect width="16" height="8"/></svg>',
      );
      const { webp } = await image(src, {
        outputDir,
        widths: [64],
        formats: ["webp"],
      });
      const sharp = await getSharp();
      expect(await sharp(webp[0].outputPath).metadata()).toMatchObject({
        width: 64,
        height: 32,
      });
    }));

  test.each([
    "1/1",
    "16/9",
  ])("keeps %s crop dimensions in HTML on a disk cache hit", (ratio) =>
    withRaster(async (src, outputDir, sharp) => {
      const options = {
        outputDir,
        widths: [48],
        formats: ["webp", "jpeg"],
        ...getCropImageOptions(ratio),
      };
      // Seed the disk without populating the in-memory result cache.
      const cold = await image(src, { ...options, useCache: false });
      const { outputPath } = cold.jpeg[0];
      const { width, height } = await sharp(outputPath).metadata();
      utimesSync(outputPath, 1, 1);

      const warm = await image(src, options);

      expect(statSync(outputPath).mtimeMs).toBe(1000);
      expect(warm.webp[0]).toMatchObject({ width, height });
      expect(generateHTML(warm, { alt: "" })).toContain(
        `width="${width}" height="${height}"`,
      );
    }));

  test("reuses a queued job after processing and separates widths (#312)", () =>
    withRaster(async (src, outputDir) => {
      const options = { outputDir, widths: [32], formats: ["webp"] };
      const pending = image(src, options);
      expect(image(src, options)).toBe(pending);
      const first = await pending;
      expect(await image(src, options)).toBe(first);
      const second = await image(src, { ...options, widths: [64] });
      expect(second.webp[0].width).toBe(64);
      expect(second.webp[0].url).not.toBe(first.webp[0].url);
    }));

  test("single candidates need neither descriptors nor sizes (#298)", () =>
    withRaster(async (src, outputDir) => {
      const result = await image(src, { outputDir, widths: [64] });
      const html = generateHTML(result, { alt: "", loading: "lazy" });
      expect(html).toContain(`srcset="${result.webp[0].url}"`);
      expect(html).not.toContain("sizes=");
      expect(html).toContain(`src="${result.jpeg[0].url}"`);
    }));

  const withJpeg = (run) =>
    withRaster(async (src, outputDir) =>
      run(await image(src, { outputDir, formats: ["jpeg"] }), src),
    );

  test("escapes alt text rather than emitting a second attribute", () =>
    withJpeg((result) => {
      expect(generateHTML(result, { alt: 'A "quote" & more' })).toContain(
        'alt="A &quot;quote&quot; &amp; more"',
      );
    }));

  test("requires an explicit alt attribute", () =>
    withJpeg((result, src) => {
      expect(() => generateHTML(result, { src })).toThrow(/Missing `alt`/);
    }));

  test("uses the final resized width for the site's filename and URL", () =>
    withRaster((_src, outputDir) =>
      withChdirAsync(outputDir, async () => {
        const { webp } = await image("photo.jpg", {
          ...DEFAULT_IMAGE_OPTIONS,
          outputDir,
          formats: ["webp"],
          widths: [64],
          transform: (instance) => instance.resize({ width: 32 }),
        });
        expect(webp[0].url).toBe("/img/photo-32.webp");
        expect(statSync(join(outputDir, "photo-32.webp")).size).toBe(
          webp[0].size,
        );
      }),
    ));

  test("rejects missing sources before queueing work", () => {
    expect(() => image("")).toThrow(/`src` is a required argument/);
  });

  test.each([
    [{ formats: ["invalid"] }, /WebP or JPEG/],
    [{ transform: "crop" }, /function.*transform/],
  ])("rejects invalid processing options %j", (options, message) =>
    withRaster(async (src, outputDir) => {
      await expect(image(src, { ...options, outputDir })).rejects.toThrow(
        message,
      );
    }));

  test.each([
    [{ width: 32 }, 32, 16],
    [{ height: 32 }, 64, 32],
  ])("derives the other dimension for a %j resize", (resize, width, height) =>
    withRaster(async (src, outputDir, sharp) => {
      const { jpeg } = await image(src, {
        outputDir,
        formats: ["jpeg"],
        transform: (instance) => instance.resize(resize),
      });
      expect(jpeg[0]).toMatchObject({ width, height });
      expect(await sharp(jpeg[0].outputPath).metadata()).toMatchObject({
        width,
        height,
      });
    }));

  test("fetches a remote image once, counts cold and warm builds accurately, and renders at requested width", () =>
    withRaster(async (src, outputDir, sharp) => {
      const serve = vi.fn((_req, response) => {
        response.writeHead(200, { "Content-Type": "image/jpeg" });
        response.end(readFileSync(src));
      });
      const server = createServer(serve);
      server.listen(0, "127.0.0.1");
      const config = new EventEmitter();
      const logWithOptions = vi.fn();
      config.logger = { logWithOptions };
      setupLogger(config);
      try {
        await once(server, "listening");
        const url = `http://127.0.0.1:${server.address().port}/photo.jpg`;
        const opts = {
          outputDir,
          widths: [32],
          cacheOptions: { directory: join(outputDir, "remote") },
        };
        const runRemoteBuild = async (calls) => {
          logWithOptions.mockClear();
          config.emit("eleventy.before");
          const result = await calls();
          config.emit("eleventy.after");
          return {
            result,
            summary: logWithOptions.mock.calls.at(-1)[0].message,
          };
        };
        const cold = await runRemoteBuild(() => image(url, opts));
        expect(serve).toHaveBeenCalledTimes(1);
        expect(cold.summary).toBe("1 image optimized");
        expect(
          await sharp(cold.result.webp[0].outputPath).metadata(),
        ).toMatchObject({
          format: "webp",
          width: 32,
          height: 16,
        });

        const warm = await runRemoteBuild(async () => {
          await image(url, opts);
          return image(url, opts);
        });
        expect(serve).toHaveBeenCalledTimes(1);
        expect(warm.summary).toBe("2 images optimized (2 cached)");
      } finally {
        config.emit("eleventy.reset");
        server.close();
      }
    }));

  test("logs one build summary and resets cache counts between builds", () =>
    withRaster(async (src, outputDir) => {
      const config = new EventEmitter();
      const logWithOptions = vi.fn();
      config.logger = { logWithOptions };
      setupLogger(config);
      setupLogger(config);
      try {
        config.emit("eleventy.before");
        const bytes = readFileSync(src);
        await image(bytes, { outputDir });
        await image(bytes, { outputDir });
        config.emit("eleventy.after");
        expect(
          logWithOptions.mock.calls.map(([entry]) => entry.message),
        ).toEqual(["Processing <Buffer>", "2 images optimized (1 cached)"]);
        logWithOptions.mockClear();
        config.emit("eleventy.before");
        await image(bytes, { outputDir });
        config.emit("eleventy.after");
        expect(logWithOptions.mock.calls.at(-1)[0].message).toBe(
          "1 image optimized (1 cached)",
        );
        logWithOptions.mockClear();
        config.emit("eleventy.before");
        config.emit("eleventy.after");
        expect(logWithOptions).not.toHaveBeenCalled();
      } finally {
        config.emit("eleventy.reset");
      }
    }));

  test("rejects empty or unusable fallback metadata", () => {
    expect(() => generateHTML({}, { alt: "" })).toThrow(/No image results/);
    expect(() => generateHTML({ unknown: [{}] }, { alt: "" })).toThrow(
      /source/,
    );
  });

  const withVariants = (run) =>
    withRaster(async (src, outputDir) =>
      run(await image(src, { outputDir, widths: [32, 64] })),
    );

  test("lazy multi-width markup includes sizes on standalone and fallback images", () =>
    withVariants(({ jpeg, webp }) => {
      const attrs = { alt: "", loading: "lazy" };
      const standalone = generateHTML({ jpeg }, attrs);
      expect(standalone).toContain(
        `srcset="${jpeg[0].srcset}, ${jpeg[1].srcset}"`,
      );
      expect(standalone).toContain('sizes="auto"');
      expect(generateHTML({ webp, jpeg }, attrs)).toContain(standalone);
    }));

  test("lazy sources can use automatic sizing with just one JPEG fallback", () =>
    withVariants(({ jpeg, webp }) => {
      const html = generateHTML(
        { webp, jpeg: [jpeg[0]] },
        { alt: "", loading: "lazy" },
      );
      expect(html).toMatch(/<source [^>]*sizes="auto"/);
      expect(html).toMatch(/<img [^>]*sizes="auto"/);
    }));

  test("requires sizes wherever eager markup uses width descriptors", () =>
    withVariants(({ jpeg, webp }) => {
      for (const candidates of [
        { jpeg },
        { webp, jpeg: [jpeg[0]] },
        { jpeg, webp: [webp[0]] },
      ]) {
        expect(() => generateHTML(candidates, { alt: "" })).toThrow(
          /Missing `sizes`/,
        );
      }
    }));

  test("escapes &, double quotes, and non-breaking spaces in attributes", () =>
    withVariants(({ jpeg }) => {
      const html = generateHTML({ jpeg: [jpeg[0]] }, { alt: 'A & "B"\u00A0C' });
      expect(html).toContain('alt="A &amp; &quot;B&quot;&nbsp;C"');
    }));
});
