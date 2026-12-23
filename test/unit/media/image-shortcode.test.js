import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import { imageShortcode } from "#media/image.js";
import { getSharp } from "#media/image-crop.js";
import { getImageCacheDir } from "#media/image-utils.js";
import { withChdirAsync, withTempDirAsync } from "#test/test-utils.js";

test("a local square crop caps responsive widths and the JPEG at the shorter edge", async () => {
  await withTempDirAsync("shortcode-crop", async (dir) => {
    const sharp = await getSharp();
    mkdirSync(join(dir, "src/images"), { recursive: true });
    await sharp({
      create: { width: 96, height: 64, channels: 3, background: "navy" },
    }).toFile(join(dir, "src/images/landscape.jpg"));

    await withChdirAsync(dir, async () => {
      const html = await imageShortcode(
        "landscape.jpg",
        "Landscape",
        "48,128",
        "",
        "100vw",
        "1/1",
      );
      const wrapper = document.createElement("div");
      wrapper.innerHTML = html;
      const source = wrapper.querySelector("source").getAttribute("srcset");
      expect(
        source.split(",").map((part) => part.trim().split(" ").at(-1)),
      ).toEqual(["48w", "64w"]);
      const fallback = wrapper.querySelector("img").getAttribute("src");
      const file = join(getImageCacheDir(), fallback.slice("/img/".length));
      expect(await sharp(file).metadata()).toMatchObject({
        format: "jpeg",
        width: 64,
        height: 64,
      });
    });
  });
});

describe("imageShortcode parameter validation", () => {
  test("throws when loading is a non-string truthy value (LiquidJS null → {})", async () => {
    await expect(
      imageShortcode("test.jpg", "alt", "", "", "", "", {}),
    ).rejects.toThrow("loading");
  });

  test("throws when classes is a non-string truthy value", async () => {
    await expect(
      imageShortcode("test.jpg", "alt", "", {}, "", ""),
    ).rejects.toThrow("classes");
  });

  test("throws when sizes is a non-string truthy value", async () => {
    await expect(
      imageShortcode("test.jpg", "alt", "", "", {}, ""),
    ).rejects.toThrow("sizes");
  });

  test("throws when aspectRatio is a non-string truthy value", async () => {
    await expect(
      imageShortcode("test.jpg", "alt", "", "", "", {}),
    ).rejects.toThrow("aspectRatio");
  });

  test("error message suggests using empty string instead of null", async () => {
    await expect(
      imageShortcode("test.jpg", "alt", "", "", {}, ""),
    ).rejects.toThrow('Use "" instead of null');
  });
});
