type Callback = (...args: any[]) => unknown;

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
    on(name: "eleventy.before" | "eleventy.afterwatch" | "eleventy.reset", callback: () => unknown): void;
    on(name: "eleventy.after", callback: (details: { dir: UserConfig["directories"] }) => unknown): void;
    addFilter(name: string, callback: Callback): void;
    addShortcode(name: string, callback: Callback): void;
    addPassthroughCopy(source: string | Record<string, string>): this;
    liquidCache: boolean;
    addWatchTarget(target: string, options?: { resetConfig?: boolean }): void;
    stylesheet?: {
        name: string;
        compile(source: string, path: string): Promise<string>;
    };
    addGlobalData(name: string, data: unknown): this;
    addTransform(name: string, callback: Callback): void;
    addCollection(name: string, callback: Callback): void;
    #private;
}
