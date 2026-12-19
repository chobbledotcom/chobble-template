import { statSync, utimesSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import image, { generateHTML } from "@chobble/image";
import { describe, expect, test } from "vitest";
import { getCropImageOptions, getSharp } from "#media/image-crop.js";
import { withTempDirAsync } from "#test/test-utils.js";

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
});
