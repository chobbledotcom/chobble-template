import { CONFIG_FILE } from "#engine/template-config.js";
import { TEMPLATE_EXTENSIONS } from "#engine/template-file-slug.js";
import TemplatePassthrough from "#engine/template-passthrough.js";
import { collectDiscoveryRules } from "#engine/util/file-discovery.js";
import { findFiles } from "#engine/util/glob-matcher.js";
import { dirContains } from "#engine/util/path-normalizer.js";

// One snapshot of the directory tree. Content edits reuse the scan results;
// additions, removals and ignore-file edits get a fresh snapshot.
export class Files {
  /** @type {Promise<string[]> | undefined} */
  #templates;
  /** @type {Promise<string[]> | undefined} */
  #globalData;

  /** @param {import("#engine/template-config.js").RuntimeConfig} config */
  constructor(config) {
    const { input, output, data, includes, layouts } = config.directories;
    this.passthrough = new TemplatePassthrough(config);
    this.templateGlob = `${input}**/*.{${TEMPLATE_EXTENSIONS.join(",")}}`;
    this.dataGlob = `${data}**/*.{json,js}`;

    const { ignoreFiles, ignored, dependencies } = collectDiscoveryRules({
      input,
      output,
      includes,
      layouts,
      data,
    });
    this.ignoreFiles = ignoreFiles;

    // Layouts, data and static files trigger rebuilds but are not templates.
    this.templateIgnores = [
      ...ignored,
      ...dependencies,
      ...this.passthrough.globs,
    ];
    this.watchIgnores = [...ignored];
    const watchTargets = new Set([input, CONFIG_FILE, ...this.ignoreFiles]);
    /** @param {string | undefined} target */
    const addWatchTarget = (target) => {
      if (!target || dirContains(input, target)) return;
      if (!dirContains(output, input) && dirContains(output, target)) return;
      watchTargets.add(target);
    };
    for (const dir of [includes, layouts, data]) addWatchTarget(dir);
    for (const root of this.passthrough.watchRoots) addWatchTarget(root);
    this.watchTargets = [...watchTargets];
  }

  getFiles() {
    if (!this.#templates) {
      this.#templates = findFiles(this.templateGlob, this.templateIgnores);
    }
    return this.#templates;
  }

  getGlobalDataFiles() {
    if (!this.#globalData) this.#globalData = findFiles(this.dataGlob);
    return this.#globalData;
  }
}
