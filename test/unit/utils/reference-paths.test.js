import { describe, expect, test } from "vitest";
import {
  downloadReferenceForms,
  downloadSrcRelative,
  imageReferenceForms,
  imageSrcRelative,
  isRemoteImageUrl,
  snippetFilename,
  snippetReferenceForms,
  thumbnailReferenceForms,
  thumbnailSrcRelative,
} from "#utils/reference-paths.js";

describe("reference-paths", () => {
  test("snippet forms preserve interior dots and normalize back to the same filename", () => {
    const forms = snippetReferenceForms("promo.v2.md");
    expect(forms).toEqual([
      "promo.v2",
      "promo.v2.md",
      "src/snippets/promo.v2.md",
      "snippets/promo.v2.md",
    ]);
    for (const ref of forms) {
      expect(snippetFilename(ref)).toBe("promo.v2.md");
    }
    expect(snippetFilename("promo")).toBe("promo.md");
    expect(snippetFilename("src/snippets/es/promo.v2.md")).toBe("promo.v2.md");
    expect(snippetFilename("../../secret")).toBe("secret.md");
  });

  test("image forms round-trip through imageSrcRelative for images/ and other directories", () => {
    for (const ref of imageReferenceForms("images/hero.v2.png")) {
      expect(imageSrcRelative(ref)).toBe("images/hero.v2.png");
    }
    expect(imageReferenceForms("files/logo.svg")).toEqual([
      "/files/logo.svg",
      "src/files/logo.svg",
    ]);
    for (const ref of imageReferenceForms("files/logo.svg")) {
      expect(imageSrcRelative(ref)).toBe("files/logo.svg");
    }
    expect(isRemoteImageUrl("https://cdn.example/a.jpg")).toBe(true);
    expect(isRemoteImageUrl("//cdn.example/a.jpg")).toBe(true);
    expect(isRemoteImageUrl("data:image/png;base64,abc")).toBe(true);
    expect(isRemoteImageUrl("/images/a.jpg")).toBe(false);
  });

  test("thumbnail and download forms round-trip through their src-relative normalizers", () => {
    for (const ref of thumbnailReferenceForms("images/cover.webp")) {
      expect(thumbnailSrcRelative(ref)).toBe("images/cover.webp");
    }
    for (const ref of downloadReferenceForms("files/guide.v2.pdf")) {
      expect(downloadSrcRelative(ref)).toBe("files/guide.v2.pdf");
    }
  });
});
