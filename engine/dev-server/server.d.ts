export type ServerRoutes = Record<string, (request: { url: URL }) => unknown>;

interface DevServerOptions {
    liveReload?: boolean;
    portReassignmentRetryCount?: number;
    pathPrefix?: string;
    onRequest?: ServerRoutes;
    logger?: {
        info(message: string): void;
        log(message: string): void;
        error(message: string): void;
    };
}

export default class EleventyDevServer {
    static getServer(name: string, dir: string, options?: DevServerOptions): EleventyDevServer;
    serve(port: number | string): void;
    ready(): Promise<void>;
    getServerUrl(host: string, pathname?: string): string;
    reload(event: {
        files: string[];
        subtype?: string;
        build: {
            stylesheets?: string[];
            templates?: { url: string; inputPath: string; content: string | Uint8Array }[];
        };
    }): void;
    sendError(event: { error: Error }): void;
    close(): Promise<void>;
}
