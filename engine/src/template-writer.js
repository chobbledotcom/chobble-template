import { readFileSync } from "node:fs";
import TemplateData from "#engine/data/template-data.js";
import { BuildError } from "#engine/errors.js";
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
  try {
    const css = await compile(readFileSync(inputPath, "utf8"), inputPath);
    writeOutputFile(outputPath, outputDir, inputPath, css);
    return 1;
  } catch (error) {
    throw new BuildError(
      `Having trouble building stylesheet ${inputPath}`,
      error,
    );
  }
}

/**
 * @param {RuntimeConfig} config
 * @param {Files} files
 * @param {string[]} paths
 * @param {string[]} changes
 * @param {boolean} incremental
 */
async function render(config, files, paths, changes, incremental) {
  const { stylesheet } = config;
  if (
    stylesheet &&
    changes.length &&
    changes.every((file) => stylesheet.cssOnly?.(file))
  ) {
    return {
      graph: config.usesGraph,
      skipCount: paths.length,
      writeCount: await writeStylesheet(stylesheet, config.directories.output),
    };
  }

  const templateData = new TemplateData(config, files);
  const renderers = { config, layouts: new Map() };
  /** @type {Map<string, TemplateEntry>} */
  const entries = new Map();
  await Promise.all(
    paths.map(async (inputPath) => {
      const template = new Template(inputPath, renderers);
      // Keep discovery order even when sidecars finish in a different order.
      /** @type {TemplateEntry} */
      const entry = { inputPath, template, data: {}, pages: [] };
      entries.set(inputPath, entry);
      try {
        entry.data = await template.getData(templateData);
      } catch (error) {
        throw new BuildError(
          `Having trouble reading data for "${inputPath}"`,
          error,
        );
      }
    }),
  );
  const graph = new TemplateDepGraph(entries.values(), config.collections);
  // Deletions, sidecars and other untracked inputs need a full render.
  const selected =
    changes.length && changes.every((file) => entries.has(file))
      ? graph.select(changes, config.usesGraph)
      : null;
  await preparePages(config, entries, graph, selected, incremental);

  const styles =
    stylesheet && !selected
      ? await writeStylesheet(stylesheet, config.directories.output)
      : 0;
  const outputs = selected
    ? entries.values().filter(({ inputPath }) => selected.has(inputPath))
    : entries.values();
  const counts = await Promise.all(
    outputs.map(async ({ template, pages, inputPath }) => {
      try {
        return await template.writePages(pages);
      } catch (error) {
        const destinations = pages.map((page) => page.outputPath).join('", "');
        throw new BuildError(
          `Having trouble writing to "${destinations}" from "${inputPath}"`,
          error,
        );
      }
    }),
  );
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
    render(config, files, paths, inputs, incremental),
  ]);
  if (incremental) config.usesGraph = graph;
  return { copies, writeCount, skipCount };
}
