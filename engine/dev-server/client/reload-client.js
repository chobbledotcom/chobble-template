/** @param {string} message */
const logReload = (message) => console.log(`[chobble] ${message}`);

/** @param {string[]} stylesheets */
function refreshStyles(stylesheets) {
  let matched = false;
  for (const link of document.querySelectorAll(
    'link[rel="stylesheet"][href]',
  )) {
    if (!(link instanceof HTMLLinkElement)) continue;
    const url = new URL(link.href);
    if (!stylesheets.includes(url.pathname)) continue;
    url.searchParams.set("_bust", String(Date.now()));
    link.href = url.href;
    matched = true;
  }
  if (!matched) return location.reload();
  logReload("CSS updated without page reload.");
}

/**
 * @param {string} data
 * @param {number} retry
 */
function handleMessage(data, retry) {
  const { type, message, build, subtype } = JSON.parse(data);
  if (type === "eleventy.status") {
    if (retry) return location.reload();
    return logReload("Connected");
  }
  if (type === "eleventy.error") {
    return console.error(`[chobble] Build error: ${message}`);
  }
  if (type !== "eleventy.reload") return;
  if (subtype === "css") return refreshStyles(build.stylesheets);
  // DOM-ready handlers must see the new markup, including menu controls.
  location.reload();
}

function connect(retry = 0) {
  const protocol = location.protocol === "https:" ? "wss:" : "ws:";
  const socket = new WebSocket(`${protocol}//${location.host}`);
  socket.onmessage = (event) => handleMessage(event.data, retry);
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
