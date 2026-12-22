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
    on(name: "eleventy.before" | "eleventy.afterwatch" | "eleventy.reset", callback: () => unknown): void;
    on(name: "eleventy.after", callback: (details: { dir: UserConfig["directories"] }) => unknown): void;
    addFilter(name: string, callback: Callback): void;
    addShortcode(name: string, callback: Callback): void;
    /** true preserves the input-relative path; a string specifies a destination. */
    passthroughCopies: Record<string, string | true>;
    liquidCache: boolean;
    stylesheet?: {
        name: string;
        compile(source: string, path: string): Promise<string>;
        /** Opt into stylesheet-only rebuild and reload for inputs that cannot affect HTML. */
        cssOnly?(file: string): boolean;
    };
    globalData: Record<string, unknown>;
    /** Defaults keyed by input-relative directory, before its local .11tydata.js. */
    directoryData: Record<string, Record<string, unknown>>;
    transformHtml?: (html: string) => string | Promise<string>;
    addCollection(name: string, callback: Callback): void;
    #private;
}
