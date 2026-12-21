export type ServerRoutes = Record<string, (request: { url: URL; patternGroups: Record<string, string | undefined> }) => unknown>;

interface DevServerOptions {
    liveReload?: boolean;
    pathPrefix?: string;
    onRequest?: ServerRoutes;
    logger?: {
        info(message: string): void;
        error(message: string): void;
    };
}

export default class DevServer {
    constructor(dir: string, options?: DevServerOptions);
    serve(port?: number | string): Promise<URL>;
    setRoutes(routes: ServerRoutes): void;
    broadcast(event:
        | { type: "eleventy.error"; message: string }
        | { type: "eleventy.reload"; subtype: "css"; build: { stylesheets: string[] } }
        | { type: "eleventy.reload"; build: { templates: { url: string; content: string }[] } }
    ): void;
    close(): Promise<void>;
}
