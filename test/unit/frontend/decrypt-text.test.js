import { describe, expect, test, vi } from "vitest";
import { decodeBase64 } from "#utils/aes-base64.js";
import { encrypt, generateKeyText } from "#utils/aes-encrypt.js";

let readyCallback = null;

vi.mock("#public/utils/on-ready.js", () => ({
  onReady: (callback) => {
    readyCallback = callback;
  },
}));

await import("#public/ui/decrypt-text.js");

const fireReady = () => readyCallback();

/** Mount a decrypt-key script plus one encrypted mailto link per address. */
const mountEncrypted = (addresses) => {
  const keyText = generateKeyText();
  const keyBytes = decodeBase64(keyText);
  const anchors = addresses.map(
    (address) =>
      `<a data-decrypt-link href="#${encrypt(`mailto:${address}`, keyBytes)}">${encrypt(address, keyBytes)}</a>`,
  );
  document.body.innerHTML = `<script data-decrypt-key="${keyText}"></script>${anchors.join("\n")}`;
};

/** Mount an encrypted link whose ciphertext lives in data-decrypt-link. */
const mountPlaceholder = (address, style) => {
  const keyText = generateKeyText();
  const keyBytes = decodeBase64(keyText);
  document.body.innerHTML = `<script data-decrypt-key="${keyText}"></script><a href="#${encrypt(`mailto:${address}`, keyBytes)}" data-decrypt-link="${encrypt(address, keyBytes)}" style="${style}"><span class="sr-only">Contact address</span>\u00a0</a>`;
  return document.querySelector("a");
};

const expectDecrypted = (link, address) => {
  expect(link.getAttribute("href")).toBe(`mailto:${address}`);
  expect(link.textContent).toBe(address);
  expect(link.hasAttribute("data-decrypt-link")).toBe(false);
};

describe("decrypt-text", () => {
  test("round-trips a build-time encrypted mailto link back to plaintext", async () => {
    mountEncrypted(["hello@example.com"]);
    const link = document.querySelector("a");

    await fireReady();

    expectDecrypted(link, "hello@example.com");
  });

  test("decrypts ciphertext stored in data-decrypt-link and clears --decrypt-width", async () => {
    const link = mountPlaceholder(
      "hello@example.com",
      "--decrypt-width: 13.5ch",
    );

    await fireReady();

    expectDecrypted(link, "hello@example.com");
    expect(link.hasAttribute("style")).toBe(false);
  });

  test("preserves unrelated inline styles when removing --decrypt-width", async () => {
    const link = mountPlaceholder(
      "hello@example.com",
      "color: red; --decrypt-width: 13.5ch",
    );

    await fireReady();

    expect(link.style.getPropertyValue("--decrypt-width")).toBe("");
    expect(link.style.color).toBe("red");
  });

  test("decrypts every marked link on the page with the same key", async () => {
    mountEncrypted(["a@example.com", "b@example.com"]);

    await fireReady();

    const hrefs = [...document.querySelectorAll("a")].map((a) =>
      a.getAttribute("href"),
    );
    expect(hrefs).toEqual(["mailto:a@example.com", "mailto:b@example.com"]);
  });

  test("leaves the page untouched when no decrypt key script exists", async () => {
    document.body.innerHTML = `<a data-decrypt-link href="#abc">abc</a>`;

    await fireReady();

    expect(document.querySelector("a").getAttribute("href")).toBe("#abc");
  });

  test("does nothing when the key attribute is empty", async () => {
    document.body.innerHTML = `
      <script data-decrypt-key=""></script>
      <a data-decrypt-link href="#abc">abc</a>
    `;

    await fireReady();

    expect(document.querySelector("a").getAttribute("href")).toBe("#abc");
  });

  test("does nothing when the page has no encrypted links", async () => {
    const keyText = generateKeyText();
    document.body.innerHTML = `<script data-decrypt-key="${keyText}"></script>`;

    await expect(fireReady()).resolves.toBeUndefined();
  });
});
