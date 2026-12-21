type BuildEvent = "eleventy.before" | "eleventy.after" | "eleventy.reset" | "eleventy.afterwatch";
type Callback = (...args: any[]) => unknown;

interface FileCompiler {
    outputFileExtension: string;
    useLayouts: boolean;
    compile(source: string, path: string): (data: unknown) => Promise<string> | undefined;
}

/** API passed to the site's configuration function. */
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
    on(name: BuildEvent, callback: (details: any) => unknown): void;
    addFilter(name: string, callback: Callback): void;
    addAsyncFilter(name: string, callback: Callback): void;
    addShortcode(name: string, callback: Callback): void;
    addAsyncShortcode(name: string, callback: Callback): void;
    addPassthroughCopy(source: string | Record<string, string>): this;
    amendLibrary(engineName: "liquid" | "md", callback: Callback): void;
    setLiquidOptions(options: object): void;
    addWatchTarget(target: string, options?: { resetConfig?: boolean }): void;
    addExtension(extension: string, compiler: FileCompiler): void;
    addGlobalData(name: string, data: unknown): this;
    addTransform(name: string, callback: Callback): void;
    addLayoutAlias(from: string, to: string): void;
    addCollection(name: string, callback: Callback): void;
    #private;
}
