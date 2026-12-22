type Callback = (...args: any[]) => unknown;

/** API passed to the site's configuration function. */
export default class UserConfig {
    readonly directories: {
        readonly input: string;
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
        /** Opt into stylesheet-only rebuild and reload for inputs that cannot affect HTML. */
        cssOnly?(file: string): boolean;
    };
    addGlobalData(name: string, data: unknown): this;
    /** Defaults keyed by input-relative directory, before its local .11tydata.js. */
    directoryData: Record<string, Record<string, unknown>>;
    transformHtml?: (html: string) => string | Promise<string>;
    addCollection(name: string, callback: Callback): void;
    #private;
}
