/**
 * Eleventy’s user-land Configuration API
 * @module 11ty/eleventy/UserConfig
 */
export default class UserConfig {
    plugins: any[];
    templateFormatsAdded: any[];
    additionalWatchTargets: any[];
    watchTargetsConfigReset: Set<any>;
    extensionMap: Set<any>;
    extensionMapClasses: {};
    dataExtensions: Map<any, any>;
    urlTransforms: any[];
    customDateParsingCallbacks: Set<any>;
    ignores: Set<any>;
    events: EventEmitter;
    /** @type {object} */
    directories: object;
    /** @type {undefined} */
    logger: undefined;
    /** @type {string} */
    dir: string;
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
    /** @type {object} */
    directoryAssignments: object;
    /** @type {object} */
    collections: object;
    /** @type {object} */
    precompiledCollections: object;
    templateFormats: any;
    /** @type {object} */
    universal: object;
    /** @type {object} */
    liquid: object;
    /** @type {object} */
    javascript: object;
    markdownHighlighter: any;
    /** @type {object} */
    libraryOverrides: object;
    /** @type {object} */
    passthroughCopies: object;
    /** @type {object} */
    layoutAliases: object;
    layoutResolution: boolean | undefined;
    /** @type {object} */
    linters: object;
    /** @type {object} */
    transforms: object;
    /** @type {object} */
    preprocessors: object;
    activeNamespace: any;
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
    dataFilterSelectors: Set<any> | undefined;
    /** @type {object} */
    libraryAmendments: object;
    serverPassthroughCopyBehavior: any;
    dataFileSuffixesOverride: any;
    dataFileDirBaseNameOverride: any;
    /** @type {object} */
    frontMatterParsingOptions: object;
    /** @type {object} */
    virtualTemplates: object;
    freezeReservedData: boolean | undefined;
    versionCheck(compatibleRange: any): void;
    on(eventName: any, callback: any): EventEmitter;
    once(eventName: any, callback: any): EventEmitter;
    emit(eventName: any, ...args: any[]): Promise<void[]>;
    setEventEmitterMode(mode: any): void;
    getFilter(name: any): any;
    getFilters(options?: {}): any;
    getShortcode(name: any): any;
    getShortcodes(options?: {}): any;
    getPairedShortcode(name: any): any;
    getPairedShortcodes(options?: {}): any;
    addMarkdownHighlighter(highlightFn: any): void;
    setMarkdownTemplateEngine(engineName: any): void;
    markdownTemplateEngine: any;
    setHtmlTemplateEngine(engineName: any): void;
    htmlTemplateEngine: any;
    addLiquidFilter(name: any, callback: any): void;
    addFilter(name: any, callback: any): void;
    addAsyncFilter(name: any, callback: any): void;
    addShortcode(name: any, callback: any): void;
    addAsyncShortcode(name: any, callback: any): void;
    addLiquidShortcode(name: any, callback: any): void;
    addPairedShortcode(name: any, callback: any): void;
    addPairedAsyncShortcode(name: any, callback: any): void;
    addPairedLiquidShortcode(name: any, callback: any): void;
    addJavaScriptFunction(name: any, callback: any): void;
    addLiquidTag(name: any, tagFn: any): void;
    _enablePluginExecution(): void;
    _disablePluginExecution(): void;
    isPluginExecution(): boolean;
    /**
     * @typedef {function|Promise<function>|object} PluginDefinition
     * @property {Function} [configFunction]
     * @property {string} [eleventyPackage]
     * @property {object} [eleventyPluginOptions={}]
     * @property {boolean} [eleventyPluginOptions.unique]
     */
    /**
     * addPlugin: async friendly in 3.0
     *
     * @param {PluginDefinition} plugin
     */
    addPlugin(plugin: any, options?: {}): any;
    /** @param {string} name */
    resolvePlugin(name: string): any;
    /** @param {string|PluginDefinition} plugin */
    hasPlugin(plugin: string | any): boolean;
    /** @param {PluginDefinition} plugin */
    _getPluginName(plugin: any): any;
    _executePlugin(plugin: any, options: any): any;
    /** @param {string} name */
    getNamespacedName(name: string): string;
    namespace(pluginNamespace: any, callback: any): Promise<void>;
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
    setTemplateFormats(templateFormats: any): void;
    addTemplateFormats(templateFormats: any): void;
    setLibrary(engineName: any, libraryInstance: any): void;
    amendLibrary(engineName: any, callback: any): void;
    setLiquidOptions(options: any): void;
    setLiquidParameterParsing(behavior: any): void;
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
    setPrecompiledCollections(collections: any): void;
    setServerPassthroughCopyBehavior(behavior: any): void;
    addUrlTransform(callback: any): void;
    setDataFileSuffixes(suffixArray: any): void;
    setDataFileBaseName(baseName: any): void;
    addTemplate(virtualInputPath: any, content: any, data: any): void;
    isVirtualTemplate(virtualInputPath: any): boolean;
    setInputDirectory(dir: any): void;
    setOutputDirectory(dir: any): void;
    setDataDirectory(dir: any): void;
    setIncludesDirectory(dir: any): void;
    setLayoutsDirectory(dir: any): void;
    setFreezeReservedData(bool: any): void;
    addDateParsing(callback: any): void;
    addGlobalData(name: any, data: any): this;
    addTransform(name: any, callback: any): void;
    addPreprocessor(name: any, fileExtensions: any, callback: any): void;
    addLinter(name: any, callback: any): void;
    addLayoutAlias(from: any, to: any): void;
    setLayoutResolution(resolution: any): void;
    enableLayoutResolution(): void;
    configureErrorReporting(options?: {}): void;
    getCollections(): any;
    addCollection(name: any, callback: any): void;
    augmentFunctionContext(fn: any, options: any): (this: any, ...args: any[]) => any;
    setConcurrency(number: any): void;
    getConcurrency(): number;
    addExperimentalBehavior(flag: any): void;
    getMergingConfigObject(): {
        transforms: any;
        linters: any;
        preprocessors: any;
        globalData: any;
        layoutAliases: any;
        layoutResolution: boolean | undefined;
        passthroughCopies: any;
        liquidOptions: any;
        liquidTags: any;
        liquidFilters: any;
        liquidShortcodes: any;
        liquidPairedShortcodes: any;
        liquidParameterParsing: any;
        javascriptFunctions: any;
        markdownHighlighter: any;
        libraryOverrides: any;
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
        plugins: any[];
        useTemplateCache: boolean | undefined;
        precompiledCollections: any;
        dataFilterSelectors: Set<any> | undefined;
        libraryAmendments: any;
        serverPassthroughCopyBehavior: any;
        urlTransforms: any[];
        virtualTemplates: any;
        freezeReservedData: boolean | undefined;
        customDateParsing: Set<any>;
        errorReporting: any;
        experimentalFlags: any[];
    };
    get DateTime(): void;
    _normalizeTemplateFormats(): void;
    configureTemplateHandling(): void;
    setDataDeepMerge(deepMerge: any): void;
    addHandlebarsHelper(): void;
    setPugOptions(): void;
    setEjsOptions(): void;
    addHandlebarsShortcode(): void;
    addPairedHandlebarsShortcode(): void;
    isDataDeepMergeModified(): void;
    setBrowserSyncConfig(): void;
    #private;
}
import EventEmitter from "./Util/AsyncEventEmitter.js";
import BenchmarkManager from "./Benchmark/BenchmarkManager.js";
