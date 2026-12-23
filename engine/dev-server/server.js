import { once } from "node:events";
import { createReadStream } from "node:fs";
import { mkdir, readFile, realpath, stat } from "node:fs/promises";
import { createServer } from "node:http";
import path from "node:path";
import { pipeline } from "node:stream/promises";
import { debuglog } from "node:util";
import mime from "mime";
import parseRange from "range-parser";
import WebSocket, { WebSocketServer } from "ws";
import { injectReload, reloadAsset } from "#dev-server/server/reload.js";
import { dirContains } from "#engine/util/path-normalizer.js";

/**
 * @typedef {import("node:http").IncomingMessage} IncomingMessage
 * @typedef {import("node:http").ServerResponse} ServerResponse
 * @typedef {{ info(message: string): void, error(message: string): void }} ServerLogger
 * @typedef {{ file: string, size: number }} ResolvedFile
 * @typedef {{ redirect: true }} RedirectResult
 */

/** @param {unknown} error */
function errorCode(error) {
  return error && typeof error === "object" && "code" in error
    ? error.code
    : undefined;
}

/** @param {unknown} error */
function errorPort(error) {
  return error &&
    typeof error === "object" &&
    "port" in error &&
    typeof error.port === "number"
    ? error.port
    : undefined;
}

/** @param {string} file */
function contentType(file) {
  const type = mime.getType(file) ?? "application/octet-stream";
  return type.startsWith("text/") ||
    type === "application/json" ||
    type === "application/javascript"
    ? `${type}; charset=utf-8`
    : type;
}

/**
 * @param {string} root
 * @param {string} file
 * @returns {Promise<ResolvedFile | undefined>}
 */
async function lookup(root, file) {
  if (!dirContains(root, file)) return;
  try {
    // Resolve links too: only files inside the published site may be served.
    const target = await realpath(file);
    if (!dirContains(root, target)) return;
    const info = await stat(target);
    if (info.isFile()) return { file: target, size: info.size };
  } catch (error) {
    const code = errorCode(error);
    if (code !== "ENOENT" && code !== "ENOTDIR") throw error;
  }
}

// When both exist, /post serves post.html and /post/ serves post/index.html.
/**
 * @param {string} root
 * @param {string} base
 * @param {boolean} slash
 * @returns {Promise<ResolvedFile | RedirectResult | undefined>}
 */
async function resolveFallbackPage(root, base, slash) {
  const index = path.join(base, "index.html");
  const html = `${base}.html`;
  const page = await lookup(root, slash ? index : html);
  if (page) return page;
  if (await lookup(root, slash ? html : index)) return { redirect: true };
}

/**
 * @param {string} root
 * @param {string} pathname
 * @returns {Promise<ResolvedFile | RedirectResult | undefined>}
 */
async function resolvePage(root, pathname) {
  const base = path.resolve(root, pathname);
  if (base === root) return lookup(root, path.join(root, "index.html"));
  if (!dirContains(root, base)) return;
  const slash = pathname.endsWith("/");
  if (!slash) {
    const exact = await lookup(root, base);
    if (exact) return exact;
  }
  return resolveFallbackPage(root, base, slash);
}

/**
 * @param {ServerResponse} res
 * @param {number} status
 * @param {string} location
 */
function sendRedirect(res, status, location) {
  res.writeHead(status, { Location: location });
  res.end();
  return true;
}

/**
 * @param {ServerResponse} res
 * @param {string} body
 * @param {boolean} inject
 */
function sendHtml(res, body, inject) {
  const html = inject ? injectReload(body) : body;
  res.setHeader("Content-Length", Buffer.byteLength(html));
  res.end(html);
}

/**
 * @param {IncomingMessage} req
 * @param {ServerResponse} res
 * @param {number} size
 * @returns {import("range-parser").Range | false | null}
 */
function resolveRange(req, res, size) {
  const header = req.headers.range;
  // No etags or last-modified validators, so If-Range always gets the full file.
  if (
    res.statusCode !== 200 ||
    !header ||
    !/^ *bytes=/.test(header) ||
    req.headers["if-range"]
  ) {
    return null;
  }
  const ranges = parseRange(size, header, { combine: true });
  if (ranges === -1) {
    res.writeHead(416, { "Content-Range": `bytes */${size}` });
    res.end();
    return false;
  }
  if (ranges === -2 || ranges.length !== 1) return null;
  const [range] = ranges;
  res.statusCode = 206;
  res.setHeader("Content-Range", `bytes ${range.start}-${range.end}/${size}`);
  return range;
}

/**
 * @param {IncomingMessage} req
 * @param {ServerResponse} res
 * @param {ResolvedFile} resolved
 * @param {boolean} inject
 */
async function sendFile(req, res, { file, size }, inject) {
  const type = contentType(file);
  res.setHeader("Content-Type", type);
  const range = resolveRange(req, res, size);
  if (range === false) return;
  if (!range && inject && type.startsWith("text/html")) {
    return sendHtml(res, await readFile(file, "utf8"), true);
  }
  res.setHeader("Accept-Ranges", "bytes");
  res.setHeader("Content-Length", range ? range.end - range.start + 1 : size);
  if (req.method === "HEAD") return res.end();
  await pipeline(createReadStream(file, range ?? undefined), res);
}

const debug = debuglog("chobble:server");

export default class DevServer {
  /**
   * @param {Error} error
   * @param {string} [url]
   */
  #report = (error, url) => {
    const detail = error.stack ?? error.message;
    this.logger.error(url ? `HTTP ${url}: ${detail}` : detail);
  };

  #http = createServer((req, res) => {
    this.#handle(req, res).catch((error) => {
      if (errorCode(error) === "ERR_STREAM_PREMATURE_CLOSE") return;
      this.#report(
        error instanceof Error ? error : new Error(String(error)),
        req.url,
      );
      if (res.headersSent) return res.destroy();
      res.writeHead(500, { "Content-Type": "text/plain; charset=utf-8" });
      res.end("Internal server error");
    });
  });
  /** @type {WebSocketServer | undefined} */
  #sockets;
  /** @type {string} */
  #root = "";
  /** @type {URL} */
  #url = new URL("http://localhost");
  /** @type {Promise<void> | undefined} */
  #closing;

  /**
   * @param {string} dir
   * @param {{ pathPrefix?: string, liveReload?: boolean, logger?: ServerLogger }} [options]
   */
  constructor(
    dir,
    { pathPrefix = "/", liveReload = true, logger = console } = {},
  ) {
    this.dir = dir;
    this.prefix = path.posix.join("/", pathPrefix, "/");
    this.logger = logger;
    this.liveReload = liveReload;
  }

  /**
   * @param {string} pathname
   * @param {ServerResponse} res
   */
  #serveReloadAsset(pathname, res) {
    if (!this.liveReload) return false;
    const script = reloadAsset(pathname);
    if (!script) return false;
    res.setHeader("Content-Type", "text/javascript; charset=utf-8");
    res.end(script);
    return true;
  }

  /**
   * @param {string} pathname
   * @param {string} search
   * @param {ServerResponse} res
   */
  #redirectPrefix(pathname, search, res) {
    if (
      this.prefix === "/" ||
      (pathname !== "/" && pathname !== this.prefix.slice(0, -1))
    ) {
      return false;
    }
    return sendRedirect(res, 302, this.prefix + search);
  }

  /** @param {string} pathname */
  #decodeLocalPath(pathname) {
    try {
      const local = decodeURIComponent(pathname.slice(this.prefix.length));
      if (local.includes("\0")) throw new URIError("Invalid path");
      return local;
    } catch (error) {
      if (!(error instanceof URIError)) throw error;
      return null;
    }
  }

  /**
   * @param {IncomingMessage} req
   * @param {ServerResponse} res
   * @param {string} pathname
   * @param {string} search
   * @param {boolean} inject
   */
  async #servePrefixed(req, res, pathname, search, inject) {
    const local = this.#decodeLocalPath(pathname);
    if (local === null) {
      res.writeHead(400);
      res.end("Invalid URL");
      return true;
    }
    const page = await resolvePage(this.#root, local);
    if (!page) return false;
    if ("redirect" in page) {
      const canonical = pathname.endsWith("/")
        ? pathname.slice(0, -1)
        : `${pathname}/`;
      return sendRedirect(res, 301, canonical + search);
    }
    await sendFile(req, res, page, inject);
    return true;
  }

  /** @param {IncomingMessage} req */
  #requestUrl(req) {
    return new URL(this.#url.origin + (req.url ?? "/"));
  }

  /**
   * @param {IncomingMessage} req
   * @param {ServerResponse} res
   */
  async #handle(req, res) {
    const { pathname, search } = this.#requestUrl(req);
    const mode = req.headers["sec-fetch-mode"];
    const inject = this.liveReload && (!mode || mode === "navigate");
    debug("%s %s", req.method, pathname);
    if (this.#serveReloadAsset(pathname, res)) return;
    if (this.#redirectPrefix(pathname, search, res)) return;
    if (
      pathname.startsWith(this.prefix) &&
      (await this.#servePrefixed(req, res, pathname, search, inject))
    ) {
      return;
    }
    res.statusCode = 404;
    const missing = await lookup(this.#root, path.join(this.#root, "404.html"));
    if (missing) return sendFile(req, res, missing, inject);
    res.setHeader("Content-Type", "text/html; charset=utf-8");
    sendHtml(
      res,
      "<!doctype html><title>Not found</title><h1>404 Not found</h1>",
      inject,
    );
  }

  /** @param {number} initialPort */
  async #listenWithRetry(initialPort) {
    let port = initialPort;
    // Interactive previews can move to the next port. Automation needs the
    // exact port requested and must never connect to another process.
    for (let attempt = 0; ; attempt++) {
      try {
        this.#http.listen({ port });
        await once(this.#http, "listening");
        return port;
      } catch (error) {
        const busyPort = errorPort(error);
        if (
          !this.liveReload ||
          errorCode(error) !== "EADDRINUSE" ||
          attempt === 10 ||
          busyPort === undefined ||
          busyPort === 65535
        ) {
          throw error;
        }
        port = busyPort + 1;
      }
    }
  }

  async serve(port = 8080) {
    // An empty watch build may not have written its first page yet.
    if (this.liveReload) await mkdir(this.dir, { recursive: true });
    this.#root = await realpath(this.dir);
    const requestedPort = await this.#listenWithRetry(port);
    const address = this.#http.address();
    const boundPort =
      typeof address === "object" && address ? address.port : requestedPort;
    this.#url = new URL(`http://localhost:${boundPort}${this.prefix}`);
    if (this.liveReload) {
      this.#sockets = new WebSocketServer({ server: this.#http });
      this.#sockets.on("error", this.#report);
      this.#sockets.on("connection", (socket) => {
        socket.on("error", this.#report);
        socket.send(
          JSON.stringify({ type: "eleventy.status", status: "connected" }),
        );
      });
    }
    this.logger.info(`Server at ${this.#url}`);
    return this.#url;
  }

  /** @param {Record<string, unknown>} event */
  broadcast(event) {
    if (!this.#sockets?.clients.size) return;
    const message = JSON.stringify(event);
    for (const socket of this.#sockets.clients) {
      if (socket.readyState === WebSocket.OPEN) socket.send(message);
    }
  }

  close() {
    if (this.#closing) return this.#closing;
    if (!this.#http.listening) return Promise.resolve();
    if (this.#sockets) {
      for (const socket of this.#sockets.clients) socket.terminate();
      this.#sockets.close();
    }
    this.#closing = once(this.#http, "close").then(() =>
      this.logger.info("Server closed."),
    );
    this.#http.close();
    this.#http.closeAllConnections();
    return this.#closing;
  }
}
