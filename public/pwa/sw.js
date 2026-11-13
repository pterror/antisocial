/*
 * The UI's service worker. The server fills in `__BUILD__` (the build's version and hash), `__SHELL__`
 * (the shell's paths, its assets content-addressed) and `__INDEX__` (the page under a
 * content-addressed name), so each build is a byte-different worker whose cache holds exactly that
 * build, whatever the server serves while it installs. A new worker waits until no page uses the
 * old one (the next launch), or until a page asks it to take over (`activate`), which a page does
 * when its server says this UI's API is too old. The API is never cached.
 */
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

self.addEventListener("fetch", (event) => {
  const url = new URL(event.request.url);
  if (url.origin !== self.location.origin || !SHELL.includes(url.pathname)) return;
  event.respondWith(caches.match(url.pathname).then((hit) => hit ?? fetch(event.request)));
});
