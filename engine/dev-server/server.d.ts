interface DevServerOptions {
    liveReload?: boolean;
    pathPrefix?: string;
    logger?: {
        info(message: string): void;
        error(message: string): void;
    };
}

export default class DevServer {
    constructor(dir: string, options?: DevServerOptions);
    serve(port?: number | string): Promise<URL>;
    broadcast(event:
        | { type: "eleventy.error"; message: string }
        | { type: "eleventy.reload"; subtype: "css"; build: { stylesheets: string[] } }
        | { type: "eleventy.reload"; build: { templates: { url: string; content: string }[] } }
    ): void;
    close(): Promise<void>;
}
