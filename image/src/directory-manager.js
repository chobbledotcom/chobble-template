import fs from "node:fs";
import path from "node:path";
import { debuglog } from "node:util";

const debugAssets = debuglog("chobble:assets");

export default class DirectoryManager {
  #dirs = new Set();

  /** @param {string} dir */
  isCreated(dir) {
    return this.#dirs.has(dir);
  }

  /** @param {string} dir */
  create(dir) {
    if (this.isCreated(dir)) {
      return;
    }

    this.#dirs.add(dir);
    debugAssets("[11ty/image] Creating directory %o", dir);
    fs.mkdirSync(dir, { recursive: true });
  }

  /** @param {string} filepath */
  createFromFile(filepath) {
    const dir = path.dirname(filepath);
    this.create(dir);
  }
}
