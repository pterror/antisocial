/*
 * The UI's service worker. The server fills in `__BUILD__` (the build's version and hash), `__SHELL__`
 * (the shell's paths, its assets content-addressed) and `__INDEX__` (the page under a
 * content-addressed name), so each build is a byte-different worker whose cache holds exactly that
 * build, whatever the server serves while it installs. A new worker waits until no page uses the
 * old one (the next launch), or until a page asks it to take over (`activate`), which a page does
 * when its server says this UI's API is too old. A navigation to any of the shell's real paths
 * (public/real-paths.ts, the rule the server answers by) is answered with the cached page; no other
 * navigation, and never the API, is answered from the cache. The server bundles this file with
 * its imports (`bundleWorker` in src/ui.ts).
 */
import { ACCOUNT_PAGE_HEADERS, isAccountPage, isShellPath } from "../real-paths.ts";

const BUILD = "__BUILD__";
const SHELL = __SHELL__;
const INDEX = "__INDEX__";

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(BUILD).then(async (cache) => {
      await cache.addAll(SHELL.filter((p) => p !== "/"));
      const page = await fetch(INDEX);
      if (!page.ok) throw new Error(`no page at ${INDEX}`);
      await cache.put("/", page);
    }),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== BUILD).map((k) => caches.delete(k)))));
});

self.addEventListener("message", (event) => {
  if (event.data === "activate") void self.skipWaiting();
});

const cached = (path, request) => caches.open(BUILD).then((cache) => cache.match(path)).then((hit) => hit ?? fetch(request));

async function page(path, request) {
  const hit = await caches.open(BUILD).then((cache) => cache.match("/"));
  if (!hit) return fetch(request);
  if (!isAccountPage(path)) return hit;
  const headers = new Headers(hit.headers);
  for (const [k, v] of Object.entries(ACCOUNT_PAGE_HEADERS)) headers.set(k, v);
  return new Response(hit.body, { status: hit.status, statusText: hit.statusText, headers });
}

self.addEventListener("fetch", (event) => {
  const url = new URL(event.request.url);
  if (url.origin !== self.location.origin) return;
  if (event.request.mode === "navigate") {
    if (isShellPath(url.pathname)) event.respondWith(page(url.pathname, event.request));
    return;
  }
  if (SHELL.includes(url.pathname)) event.respondWith(cached(url.pathname, event.request));
});
