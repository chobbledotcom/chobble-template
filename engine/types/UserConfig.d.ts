/**
 * Eleventy’s user-land Configuration API
 * @module 11ty/eleventy/UserConfig
 */
export default class UserConfig {
    plugins: Array<(config: UserConfig) => unknown>;
    templateFormatsAdded: any[];
    additionalWatchTargets: any[];
    watchTargetsConfigReset: Set<any>;
    extensionMap: Set<any>;
    extensionMapClasses: {};
    dataExtensions: Map<any, any>;
    ignores: Set<any>;
    events: EventEmitter;
    /** @type {object} */
    directories: object;
    /** @type {undefined} */
    logger: undefined;
    /** @type {string} */
    pathPrefix: string;
    /** @type {object} */
    errorReporting: object;
    _getUniqueId(): number | undefined;
    reset(): void;
    /** @type {BenchmarkManager} */
    benchmarkManager: BenchmarkManager | undefined;
    /** @type {object} */
    benchmarks: object;
    collections: object;
    /** @type {object} */
    liquid: object;
    /** @type {object} */
    javascript: object;
    /** @type {object} */
    passthroughCopies: object;
    /** @type {object} */
    layoutAliases: object;
    layoutResolution: boolean | undefined;
    /** @type {object} */
    transforms: object;
    dynamicPermalinks: boolean | undefined;
    useGitIgnore: boolean | undefined;
    watchIgnores: Set<any> | undefined;
    /** @type {object} */
    extensionConflictMap: object;
    watchJavaScriptDependencies: boolean | undefined;
    /** @type {object} */
    serverOptions: object;
    /** @type {object} */
    globalData: object;
    /** @type {object} */
    chokidarConfig: object;
    watchThrottleWaitTime: number | undefined;
    quietMode: boolean | undefined;
    useTemplateCache: boolean | undefined;
    /** @type {object} */
    libraryAmendments: object;
    serverPassthroughCopyBehavior: any;
    dataFileSuffixesOverride: any;
    dataFileDirBaseNameOverride: any;
    /** @type {object} */
    frontMatterParsingOptions: object;
    freezeReservedData: boolean | undefined;
    versionCheck(compatibleRange: any): void;
    on(eventName: any, callback: any): EventEmitter;
    once(eventName: any, callback: any): EventEmitter;
    emit(eventName: any, ...args: any[]): Promise<void[]>;
    setEventEmitterMode(mode: any): void;
    getFilter(name: any): any;
    addFilter(name: any, callback: any): void;
    addAsyncFilter(name: any, callback: any): void;
    addShortcode(name: any, callback: any): void;
    addAsyncShortcode(name: any, callback: any): void;
    addJavaScriptFunction(name: any, callback: any): void;
    addPlugin(plugin: (config: UserConfig) => unknown): void;
    /**
     * Adds a path to a file or directory to the list of pass-through copies
     * which are copied as-is to the output.
     *
     * @param {string|object} fileOrDir The path to the file or directory that should
     * be copied. OR an object where the key is the input glob and the property is the output directory
     * @param {object} copyOptions options for recursive-copy.
     * see https://www.npmjs.com/package/recursive-copy#arguments
     * default options are defined in TemplatePassthrough copyOptionsDefault
     * @returns {any} a reference to the `EleventyConfig` object.
     */
    addPassthroughCopy(fileOrDir: string | object, copyOptions?: object): any;
    addTemplateFormats(templateFormats: any): void;
    amendLibrary(engineName: any, callback: any): void;
    setLiquidOptions(options: any): void;
    setDynamicPermalinks(enabled: any): void;
    setUseGitIgnore(enabled: any): void;
    addWatchTarget(additionalWatchTargets: any, options?: {}): void;
    setWatchJavaScriptDependencies(watchEnabled: any): void;
    setServerOptions(options?: {}, override?: boolean): void;
    setChokidarConfig(options?: {}): void;
    setWatchThrottleWaitTime(time?: number): void;
    setFrontMatterParsingOptions(options?: {}): void;
    _setQuietModeOverride(quietMode: any): void;
    setQuietMode(quietMode: any): void;
    addEngine(fileExtension: any, classInstance: any): void;
    addExtension(fileExtension: any, options?: {}): void;
    addDataExtension(extensionList: any, parser: any): void;
    setUseTemplateCache(bypass: any): void;
    setServerPassthroughCopyBehavior(behavior: any): void;
    setDataFileSuffixes(suffixArray: any): void;
    setDataFileBaseName(baseName: any): void;
    setFreezeReservedData(bool: any): void;
    addGlobalData(name: any, data: any): this;
    addTransform(name: any, callback: any): void;
    addLayoutAlias(from: any, to: any): void;
    setLayoutResolution(resolution: any): void;
    enableLayoutResolution(): void;
    configureErrorReporting(options?: {}): void;
    getCollections(): any;
    addCollection(name: any, callback: any): void;
    augmentFunctionContext(fn: any, options: any): (this: any, ...args: any[]) => any;
    setConcurrency(number: any): void;
    getConcurrency(): number;
    getMergingConfigObject(): {
        transforms: any;
        globalData: any;
        layoutAliases: any;
        layoutResolution: boolean | undefined;
        passthroughCopies: any;
        liquidOptions: any;
        liquidFilters: any;
        liquidShortcodes: any;
        javascriptFunctions: any;
        dynamicPermalinks: boolean | undefined;
        useGitIgnore: boolean | undefined;
        ignores: Set<any>;
        watchIgnores: Set<any> | undefined;
        watchJavaScriptDependencies: boolean | undefined;
        additionalWatchTargets: any[];
        watchTargetsConfigReset: Set<any>;
        serverOptions: any;
        chokidarConfig: any;
        watchThrottleWaitTime: number | undefined;
        frontMatterParsingOptions: any;
        dataExtensions: Map<any, any>;
        extensionMap: Set<any>;
        extensionMapClasses: {};
        quietMode: boolean | undefined;
        events: EventEmitter;
        benchmarkManager: BenchmarkManager | undefined;
        useTemplateCache: boolean | undefined;
        libraryAmendments: any;
        serverPassthroughCopyBehavior: any;
        freezeReservedData: boolean | undefined;
        errorReporting: any;
    };
    #private;
}
import EventEmitter from "./Util/AsyncEventEmitter.js";
import BenchmarkManager from "./Benchmark/BenchmarkManager.js";
