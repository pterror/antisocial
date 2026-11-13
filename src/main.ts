/**
 * One process: the relay, four devices connected to it over WebSocket, and a web UI that looks
 * through any one device at a time. The UI is a view; every write it asks for goes through a
 * device's replica and on to the relay as signed ops.
 */
import { api } from "./http.ts";
import { buildWorld } from "./world.ts";

const port = Number(process.env.PORT ?? 8787);
const scenario = await buildWorld();

const root = new URL("..", import.meta.url).pathname;

/**
 * Interact's packages are linked from its checkout, so a bare import inside them would resolve
 * from that checkout's own node_modules. CodeMirror stops working with two copies of
 * `@codemirror/state` on a page, so every shared package resolves from this project's install.
 */
const onePerPage: import("bun").BunPlugin = {
  name: "one copy per page",
  setup(build) {
    build.onResolve({ filter: /^@(codemirror|lezer|pterror)\// }, (args) => ({ path: Bun.resolveSync(args.path, root) }));
  },
};

const built = await Bun.build({ entrypoints: [`${root}public/main.tsx`], target: "browser", minify: false, plugins: [onePerPage] });
if (!built.success) throw new AggregateError(built.logs, "building the UI failed");
const [bundle] = built.outputs;
if (!bundle) throw new Error("building the UI produced nothing");
const appJs = await bundle.text();
const indexHtml = Bun.file(new URL("../public/index.html", import.meta.url));
const chromeCss = Bun.file(new URL("../public/chrome.css", import.meta.url));
const spaceCss = Bun.file(new URL("../public/space.css", import.meta.url));

const answer = api(scenario);

const server = Bun.serve({
  port,
  idleTimeout: 0,
  async fetch(req) {
    const url = new URL(req.url);
    if (url.pathname === "/") return new Response(indexHtml, { headers: { "content-type": "text/html; charset=utf-8" } });
    if (url.pathname === "/app.js") return new Response(appJs, { headers: { "content-type": "text/javascript" } });
    if (url.pathname === "/favicon.ico") return new Response(null, { status: 204 });
    if (url.pathname === "/chrome.css") return new Response(chromeCss, { headers: { "content-type": "text/css" } });
    if (url.pathname === "/space.css") return new Response(spaceCss, { headers: { "content-type": "text/css" } });
    return answer(req);
  },
});

console.log(`antisocial-network prototype: http://localhost:${String(server.port)}  (relay at ${scenario.relay.url})`);

const shutdown = async (): Promise<void> => {
  for (const d of scenario.devices.values()) d.close();
  await scenario.relay.stop();
  await server.stop(true);
  process.exit(0);
};
process.on("SIGINT", () => void shutdown());
process.on("SIGTERM", () => void shutdown());
