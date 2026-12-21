const log = (message) => console.log(`[chobble] ${message}`);
const cacheKey = "_bust";

function refreshStyles(stylesheets) {
	let matched = false;
	for (const link of document.querySelectorAll('link[rel="stylesheet"][href]')) {
		const url = new URL(link.href);
		if (!stylesheets.includes(url.pathname)) continue;
		url.searchParams.set(cacheKey, Date.now());
		link.href = url.href;
		matched = true;
	}
	if (!matched) return location.reload();
	log("CSS updated without page reload.");
}

function beforeUpdate(from, to) {
	if (from.hasAttribute("inert") || from.matches(":is(input,textarea,select):focus")) return false;
	// Don't revert the cache-busted URL on the next HTML edit.
	if (from.tagName === "LINK" && from.href && from.href.includes(cacheKey)) {
		const url = new URL(from.href);
		url.searchParams.delete(cacheKey);
		if (url.href === new URL(to.getAttribute("href"), document.baseURI).href) to.href = from.href;
	}
	if (from.tagName === "SCRIPT") {
		if (!from.isEqualNode(to)) location.reload();
		return false;
	}
}

async function refreshPage(templates) {
	const page = templates.find(({ url }) => url === location.pathname);
	if (!page) return location.reload();
	const { default: morphdom } = await import("./morphdom.js");
	const next = new DOMParser().parseFromString(page.content, "text/html");
	morphdom(document.documentElement, next.documentElement, {
		onBeforeElUpdated: beforeUpdate,
		// Removed links may be authored or injected by a component. A fresh
		// navigation drops stale CSS and lets components recreate their styles.
		onNodeDiscarded(node) {
			if (node.nodeName === "LINK" && node.relList.contains("stylesheet")) location.reload();
		},
		onNodeAdded(node) {
			if (node.nodeName === "SCRIPT") location.reload();
		},
	});
	log("HTML delta applied without page reload.");
}

function connect(retry = 0) {
	const protocol = location.protocol === "https:" ? "wss:" : "ws:";
	const socket = new WebSocket(`${protocol}//${location.host}`);
	socket.onmessage = async (event) => {
		const { type, message, build, subtype } = JSON.parse(event.data);
		if (type === "eleventy.status") {
			if (retry) return location.reload();
			log("Connected");
		} else if (type === "eleventy.error") {
			console.error(`[chobble] Build error: ${message}`);
		} else if (type === "eleventy.reload") {
			if (subtype === "css") return refreshStyles(build.stylesheets);
			try {
				await refreshPage(build.templates);
			} catch (error) {
				console.error("[chobble] HTML update failed", error);
				location.reload();
			}
		}
	};
	socket.onclose = () => {
		const reconnect = () => {
			clearTimeout(timer);
			window.removeEventListener("focus", reconnect);
			connect(retry + 1);
		};
		const timer = setTimeout(reconnect, Math.min(2000 * 2 ** retry, 30000));
		window.addEventListener("focus", reconnect);
	};
}

connect();
