import { isBuiltin } from "node:module";
import { importFromString, parseCode, walkCode } from "import-module-string";

export async function scriptData(source, inputPath) {
	const literal = source.trimStart().startsWith("{");
	const code = literal ? `export default ${source}` : source;
	const data = { page: { inputPath } };
	const ast = parseCode(code);
	const { imports } = walkCode(ast);
	for (const name of imports) {
		if (isBuiltin(name)) continue;
		// Resolve local modules and packages from the template, not the engine.
		const { RetrieveGlobals } = await import("node-retrieve-globals");
		const vm = new RetrieveGlobals(code, { filePath: inputPath, transformEsmImports: true });
		return vm.getGlobalContext(data, { reuseGlobal: true, dynamicImport: true });
	}
	const result = await importFromString(code, { ast, data, filePath: inputPath, implicitExports: !literal });
	return literal ? result.default : result;
}
