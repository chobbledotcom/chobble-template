import { createHash } from "node:crypto";
import { basename } from "node:path";
import { createMessageConnection } from "vscode-jsonrpc/node.js";
import { transformCss } from "#scripts/lib/css.js";
import { liquidProject, transformLiquid } from "#scripts/lib/liquid.js";
import { transformPages } from "#scripts/lib/pages-cms.js";

/** @typedef {{ projectHandle: string }} Project */
/** @type {Map<string, import("#scripts/lib/liquid.js").Scopes>} */
const scopes = new Map();
const connection = createMessageConnection(process.stdin, process.stdout);
connection.onRequest("initialize", () => ({
  positionEncoding: "utf-16",
  diagnosticSource: "chobble",
}));
connection.onRequest(
  "openProject",
  async (/** @type {Project & { configFileName: string }} */ request) => {
    const { snapshot, watchedFiles, targets, isExcluded } = await liquidProject(
      request.configFileName,
    );
    scopes.set(request.projectHandle, {
      ...JSON.parse(snapshot),
      targets,
      isExcluded,
    });
    return {
      configIdentity: createHash("sha256")
        .update(snapshot)
        .update(JSON.stringify(targets))
        .digest("hex"),
      watchedFiles,
    };
  },
);
connection.onRequest(
  "transform",
  (/** @type {Project & { fileName: string, content: string }} */ request) => {
    const { fileName, content, projectHandle } = request;
    if (basename(fileName) === ".pages.yml") return transformPages(content);
    const project = scopes.get(projectHandle);
    if (!project) throw new Error(`Unknown mapper project ${projectHandle}`);
    if (/\.s?css$/.test(fileName))
      return transformCss(content, project.targets);
    return transformLiquid(fileName, content, project);
  },
);
connection.onRequest("closeProject", (/** @type {Project} */ request) => {
  scopes.delete(request.projectHandle);
  return null;
});
connection.listen();
