type Callback = (...args: never[]) => unknown;

export interface CollectionItem {
    readonly inputPath: string;
    readonly url: string | false;
    readonly fileSlug: string;
    readonly filePathStem: string;
    readonly date: Date;
    readonly data: Record<string, unknown>;
    readonly pageNumber?: number;
    readonly templateContent: string;
    readonly content: string;
}

export interface CollectionApi<Item = CollectionItem> {
    getAll(): Item[];
    getFilteredByTag(tag: string): Item[];
    hasPublishedUrl(url: string): boolean;
}

export interface EngineLogger {
    isVerbose: boolean;
    logsFiles: boolean;
    log(message: string): void;
    error(message: string): void;
    logWithOptions(options: Record<string, unknown>): void;
}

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
    readonly logger: EngineLogger;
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
    addCollection<Item = CollectionItem>(name: string, callback: (collectionApi: CollectionApi<Item>) => unknown): void;
    #private;
}
