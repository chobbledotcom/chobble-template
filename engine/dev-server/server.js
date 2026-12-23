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
import { injectReload, reloadAsset } from "./server/reload.js";

const debug = debuglog("chobble:server");

function contentType(file) {
	const type = mime.getType(file) ?? "application/octet-stream";
	return type.startsWith("text/") || type === "application/json" || type === "application/javascript"
		? `${type}; charset=utf-8` : type;
}

function inside(root, file) {
	const relative = path.relative(root, file);
	return relative !== ".." && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative);
}

async function lookup(root, file) {
	if (!inside(root, file)) return;
	try {
		// Resolve links too: only files inside the published site may be served.
		const target = await realpath(file);
		if (!inside(root, target)) return;
		const info = await stat(target);
		if (info.isFile()) return { file: target, size: info.size };
	} catch (error) {
		if (error.code !== "ENOENT" && error.code !== "ENOTDIR") throw error;
	}
}

// When both exist, /post serves post.html and /post/ serves post/index.html.
async function resolvePage(root, pathname) {
	const base = path.resolve(root, pathname);
	if (base === root) return lookup(root, path.join(root, "index.html"));
	if (!inside(root, base)) return;
	const slash = pathname.endsWith("/");
	if (!slash) {
		const exact = await lookup(root, base);
		if (exact) return exact;
	}
	const index = path.join(base, "index.html");
	const html = `${base}.html`;
	const page = await lookup(root, slash ? index : html);
	if (page) return page;
	if (await lookup(root, slash ? html : index)) return { redirect: true };
}

function sendHtml(res, body, inject) {
	if (inject) body = injectReload(body);
	res.setHeader("Content-Length", Buffer.byteLength(body));
	res.end(body);
}

async function sendFile(req, res, { file, size }, inject) {
	const type = contentType(file);
	res.setHeader("Content-Type", type);
	let range;
	// No etags or last-modified validators, so If-Range always gets the full file.
	if (res.statusCode === 200 && /^ *bytes=/.test(req.headers.range) && !req.headers["if-range"]) {
		const ranges = parseRange(size, req.headers.range, { combine: true });
		if (ranges === -1) {
			res.writeHead(416, { "Content-Range": `bytes */${size}` });
			return res.end();
		}
		if (ranges.length === 1) {
			[range] = ranges;
			res.statusCode = 206;
			res.setHeader("Content-Range", `bytes ${range.start}-${range.end}/${size}`);
		}
	}
	if (!range && inject && type.startsWith("text/html")) {
		return sendHtml(res, await readFile(file, "utf8"), true);
	}
	res.setHeader("Accept-Ranges", "bytes");
	res.setHeader("Content-Length", range ? range.end - range.start + 1 : size);
	if (req.method === "HEAD") return res.end();
	await pipeline(createReadStream(file, range), res);
}

export default class DevServer {
	#report = (error, url) => {
		const detail = error.stack ?? error.message;
		this.logger.error(url ? `HTTP ${url}: ${detail}` : detail);
	};

	#http = createServer((req, res) => {
		this.#handle(req, res).catch((error) => {
			if (error.code === "ERR_STREAM_PREMATURE_CLOSE") return;
			this.#report(error, req.url);
			if (res.headersSent) return res.destroy();
			res.writeHead(500, { "Content-Type": "text/plain; charset=utf-8" });
			res.end("Internal server error");
		});
	});
	#sockets;
	#root;
	#url;
	#closing;

	constructor(dir, { pathPrefix = "/", liveReload = true, logger = console } = {}) {
		this.dir = dir;
		this.prefix = path.posix.join("/", pathPrefix, "/");
		this.logger = logger;
		this.liveReload = liveReload;
	}

	async #handle(req, res) {
		const url = new URL(this.#url.origin + req.url);
		const { pathname, search } = url;
		const mode = req.headers["sec-fetch-mode"];
		const inject = this.liveReload && (!mode || mode === "navigate");
		debug("%s %s", req.method, pathname);
		if (this.liveReload) {
			const script = reloadAsset(pathname);
			if (script) {
				res.setHeader("Content-Type", "text/javascript; charset=utf-8");
				return res.end(script);
			}
		}
		if (this.prefix !== "/" && (pathname === "/" || pathname === this.prefix.slice(0, -1))) {
			res.writeHead(302, { Location: this.prefix + search });
			return res.end();
		}
		if (pathname.startsWith(this.prefix)) {
			let local;
			try {
				local = decodeURIComponent(pathname.slice(this.prefix.length));
				if (local.includes("\0")) throw new URIError("Invalid path");
			} catch (error) {
				if (!(error instanceof URIError)) throw error;
				res.writeHead(400);
				return res.end("Invalid URL");
			}
			const page = await resolvePage(this.#root, local);
			if (page) {
				if ("redirect" in page) {
					const canonical = pathname.endsWith("/") ? pathname.slice(0, -1) : `${pathname}/`;
					res.writeHead(301, { Location: canonical + search });
					return res.end();
				}
				return sendFile(req, res, page, inject);
			}
		}
		res.statusCode = 404;
		const missing = await lookup(this.#root, path.join(this.#root, "404.html"));
		if (missing) return sendFile(req, res, missing, inject);
		res.setHeader("Content-Type", "text/html; charset=utf-8");
		sendHtml(res, "<!doctype html><title>Not found</title><h1>404 Not found</h1>", inject);
	}

	async serve(port = 8080) {
		// An empty watch build may not have written its first page yet.
		if (this.liveReload) await mkdir(this.dir, { recursive: true });
		this.#root = await realpath(this.dir);
		// Interactive previews can move to the next port. Automation needs the
		// exact port requested and must never connect to another process.
		for (let attempt = 0; ; attempt++) {
			try {
				this.#http.listen({ port });
				await once(this.#http, "listening");
				break;
			} catch (error) {
				if (!this.liveReload || error.code !== "EADDRINUSE" || attempt === 10 || error.port === 65535) throw error;
				port = error.port + 1;
			}
		}
		const address = this.#http.address();
		const boundPort = typeof address === "object" && address ? address.port : port;
		this.#url = new URL(`http://localhost:${boundPort}${this.prefix}`);
		if (this.liveReload) {
			this.#sockets = new WebSocketServer({ server: this.#http });
			this.#sockets.on("error", this.#report);
			this.#sockets.on("connection", (socket) => {
				socket.on("error", this.#report);
				socket.send(JSON.stringify({ type: "eleventy.status", status: "connected" }));
			});
		}
		this.logger.info(`Server at ${this.#url}`);
		return this.#url;
	}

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
		this.#closing = once(this.#http, "close").then(() => this.logger.info("Server closed."));
		this.#http.close();
		this.#http.closeAllConnections();
		return this.#closing;
	}
}
