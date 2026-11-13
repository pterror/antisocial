/*
 * The UI's service worker. `__BUILD__` is replaced with the build's version and hash when served, so
 * each build is a byte-different worker: the browser installs it beside the old one, and it takes
 * over once no page uses the old one (the next launch). The shell is served from the cache the build
 * filled, so the UI opens offline; the API is never cached.
 */
const BUILD = "__BUILD__";
const SHELL = ["/", "/app.js", "/chrome.css", "/space.css", "/manifest.webmanifest"];

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(BUILD).then((cache) => cache.addAll(SHELL)));
});

self.addEventListener("activate", (event) => {
  event.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== BUILD).map((k) => caches.delete(k)))));
});

self.addEventListener("fetch", (event) => {
  const url = new URL(event.request.url);
  if (url.origin !== self.location.origin || !SHELL.includes(url.pathname)) return;
  event.respondWith(caches.match(event.request).then((hit) => hit ?? fetch(event.request)));
});
