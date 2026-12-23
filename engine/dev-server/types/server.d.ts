interface DevServerOptions {
    liveReload?: boolean;
    pathPrefix?: string;
    logger?: {
        info(message: string): void;
        error(message: string): void;
    };
}

export default class DevServer {
    readonly dir: string;
    readonly prefix: string;
    constructor(dir: string, options?: DevServerOptions);
    serve(port?: number | string): Promise<URL>;
    broadcast(event:
        | { type: "eleventy.error"; message: string }
        | { type: "eleventy.reload"; subtype: "css"; build: { stylesheets: string[] } }
        | { type: "eleventy.reload" }
    ): void;
    close(): Promise<void>;
}
