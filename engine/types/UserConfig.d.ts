import type { ServerRoutes } from "@chobble/dev-server";

type BuildEvent = "eleventy.before" | "eleventy.after" | "eleventy.reset" | "eleventy.afterwatch";
type Callback = (...args: any[]) => unknown;

interface FileCompiler {
    outputFileExtension: string;
    useLayouts: boolean;
    compile(source: string, path: string): (data: unknown) => Promise<string> | undefined;
}

/** API passed to the site's configuration function and its plugins. */
export default class UserConfig {
    readonly directories: {
        readonly input: string;
        readonly inputFile?: string;
        readonly inputGlob?: string;
        readonly output: string;
        readonly data: string;
        readonly includes: string;
        readonly layouts?: string;
    };
    readonly pathPrefix: string;
    readonly ignores: Set<string>;
    readonly watchIgnores: Set<string>;
    versionCheck(compatibleRange: string): void;
    on(name: BuildEvent, callback: (details: any) => unknown): void;
    getFilter(name: string): Callback | undefined;
    addFilter(name: string, callback: Callback): void;
    addAsyncFilter(name: string, callback: Callback): void;
    addShortcode(name: string, callback: Callback): void;
    addAsyncShortcode(name: string, callback: Callback): void;
    addJavaScriptFunction(name: string, callback: Callback): void;
    addPlugin(plugin: (config: UserConfig) => unknown): void;
    addPassthroughCopy(source: string | Record<string, string>): this;
    amendLibrary(engineName: "liquid" | "md", callback: Callback): void;
    setLiquidOptions(options: object): void;
    setUseGitIgnore(enabled: boolean): void;
    addWatchTarget(target: string, options?: { resetConfig?: boolean }): void;
    setServerOptions(options: { onRequest: ServerRoutes }): void;
    setChokidarConfig(options?: object): void;
    setWatchThrottleWaitTime(time?: number): void;
    setQuietMode(enabled: boolean): void;
    addExtension(extension: string, compiler: FileCompiler): void;
    setUseTemplateCache(enabled: boolean): void;
    addGlobalData(name: string, data: unknown): this;
    addTransform(name: string, callback: Callback): void;
    addLayoutAlias(from: string, to: string): void;
    setLayoutResolution(enabled: boolean): void;
    configureErrorReporting(options?: { allowMissingExtensions?: boolean }): void;
    addCollection(name: string, callback: Callback): void;
    setConcurrency(number: number): void;
    #private;
}
