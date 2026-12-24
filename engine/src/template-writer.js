import { readFileSync } from "node:fs";
import TemplateData from "#engine/data/template-data.js";
import { BuildError, withBuildErrorAsync } from "#engine/errors.js";
import Template from "#engine/template.js";
import { preparePages } from "#engine/template-map.js";
import { writeOutputFile } from "#engine/template-permalink.js";
import { TemplateDepGraph } from "#engine/util/template-dep-graph.js";

/**
 * @typedef {import("#engine/template-config.js").RuntimeConfig} RuntimeConfig
 * @typedef {import("#engine/template-config.js").RuntimeStylesheet} RuntimeStylesheet
 * @typedef {import("#engine/template-map.js").TemplateEntry} TemplateEntry
 * @typedef {import("#engine/files.js").Files} Files
 */

/**
 * @param {RuntimeStylesheet} stylesheet
 * @param {string} outputDir
 */
async function writeStylesheet({ inputPath, outputPath, compile }, outputDir) {
  if (!inputPath || typeof outputPath !== "string") {
    throw new BuildError("Stylesheet paths are not resolved.");
  }
  return withBuildErrorAsync(
    `Having trouble building stylesheet ${inputPath}`,
    async () => {
      const css = await compile(readFileSync(inputPath, "utf8"), inputPath);
      writeOutputFile(outputPath, outputDir, inputPath, css);
      return 1;
    },
  );
}

/** @type {() => Map<string, TemplateEntry>} */
const emptyEntryMap = () => new Map();
/** @type {() => Record<string, unknown>} */
const emptyData = () => ({});
/** @type {() => import("#engine/template.js").TemplatePage[]} */
const emptyEntryPages = () => [];

/**
 * @param {RuntimeConfig} config
 * @param {Files} files
 * @param {string[]} paths
 */
async function loadEntries(config, files, paths) {
  const templateData = new TemplateData(config, files);
  const renderers = { config, layouts: new Map() };
  const entries = emptyEntryMap();
  await Promise.all(
    paths.map(async (inputPath) => {
      const template = new Template(inputPath, renderers);
      // Keep discovery order even when sidecars finish in a different order.
      const entry = {
        inputPath,
        template,
        data: emptyData(),
        pages: emptyEntryPages(),
      };
      entries.set(inputPath, entry);
      entry.data = await withBuildErrorAsync(
        `Having trouble reading data for "${inputPath}"`,
        () => template.getData(templateData),
      );
    }),
  );
  return entries;
}

/**
 * @param {Iterable<TemplateEntry>} outputs
 */
const writeEntryOutputs = (outputs) =>
  Promise.all(
    Array.from(outputs, ({ template, pages, inputPath }) =>
      withBuildErrorAsync(
        () => {
          const destinations = pages
            .map((page) => page.outputPath)
            .join('", "');
          return `Having trouble writing to "${destinations}" from "${inputPath}"`;
        },
        () => template.writePages(pages),
      ),
    ),
  );

/**
 * @param {RuntimeConfig} config
 * @param {string[]} paths
 * @param {string[]} changes
 */
const isStylesheetOnly = (config, paths, changes) =>
  config.stylesheet &&
  changes.length &&
  changes.every((file) => config.stylesheet?.cssOnly?.(file))
    ? paths.length
    : undefined;

/**
 * @param {RuntimeConfig} config
 * @param {Files} files
 * @param {string[]} paths
 * @param {string[]} changes
 * @param {boolean} incremental
 */
async function renderTemplates(config, files, paths, changes, incremental) {
  const skipCount = isStylesheetOnly(config, paths, changes);
  if (skipCount !== undefined && config.stylesheet) {
    return {
      graph: config.usesGraph,
      skipCount,
      writeCount: await writeStylesheet(
        config.stylesheet,
        config.directories.output,
      ),
    };
  }
  const entries = await loadEntries(config, files, paths);
  const graph = new TemplateDepGraph(entries.values(), config.collections);
  const selected =
    changes.length && changes.every((file) => entries.has(file))
      ? graph.select(changes, config.usesGraph)
      : null;
  await preparePages(config, entries, graph, selected, incremental);
  const styles =
    config.stylesheet && !selected
      ? await writeStylesheet(config.stylesheet, config.directories.output)
      : 0;
  const outputs = selected
    ? entries.values().filter(({ inputPath }) => selected.has(inputPath))
    : entries.values();
  const counts = await writeEntryOutputs(outputs);
  return {
    graph,
    skipCount: entries.size - counts.length,
    writeCount: counts.reduce((sum, count) => sum + count, styles),
  };
}

/**
 * @param {RuntimeConfig} config
 * @param {Files} files
 * @param {string[]} changes
 * @param {{ incremental?: boolean }} [options]
 */
export async function writeSite(
  config,
  files,
  changes,
  { incremental = false } = {},
) {
  // A failed config reload leaves no successful build to update incrementally.
  const inputs =
    incremental &&
    config.usesGraph &&
    changes.every((file) => config.directories.isTemplateFile(file))
      ? changes
      : [];
  const paths = await files.getFiles();
  const [copies, { graph, writeCount, skipCount }] = await Promise.all([
    files.passthrough.copyAll(inputs),
    renderTemplates(config, files, paths, inputs, incremental),
  ]);
  if (incremental) config.usesGraph = graph;
  return { copies, writeCount, skipCount };
}
