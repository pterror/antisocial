/**
 * Serves the pages, and hands everything else to the world's server, so both are one origin to the
 * browser, as cookies and `/live` need. For development: `bun run world`. In front of others, any
 * proxy that serves the built files and passes these paths on does the same.
 *
 *   bun run ui/serve.ts [--port 8080] [--world http://127.0.0.1:8790] [--minify] [--demo <file>]
 */
import { watch } from "node:fs";
import { parseArgs } from "node:util";
import type { ServerWebSocket } from "bun";
import { isShellPath } from "../public/real-paths.ts";
import { buildPages } from "./build.ts";

interface Pair {
  to: WebSocket;
  /** What came before the other side was open. */
  early: (string | Buffer)[];
}

export async function servePages(o: { port: number; world: string; minify?: boolean; demo?: string; watch?: boolean }): Promise<{ port: number; stop: () => Promise<void> }> {
  let pages = await buildPages(o.minify === true);
  const watchers = o.watch !== true ? [] : ["ui", "client", "public"].map((d) => {
    let again: ReturnType<typeof setTimeout> | undefined;
    return watch(new URL(`../${d}`, import.meta.url).pathname, { recursive: true }, () => {
      clearTimeout(again);
      again = setTimeout(() => void buildPages(false).then((p) => { pages = p; console.log("built"); }, (e: unknown) => { console.error(e); }), 100);
    });
  });
  const server = Bun.serve<Pair>({
    port: o.port,
    hostname: "127.0.0.1",
    // A file is sent in one request for each piece; the world's server has its own limits.
    maxRequestBodySize: Number.MAX_SAFE_INTEGER,
    idleTimeout: 0,
    async fetch(req, self) {
      const url = new URL(req.url);
      if (url.pathname === "/live") {
        const to = new WebSocket(`${o.world.replace(/^http/, "ws")}${url.pathname}${url.search}`, { headers: { cookie: req.headers.get("cookie") ?? "", origin: o.world } } as never);
        const data: Pair = { to, early: [] };
        // The browser's side opens only if the world's does, so a refusal is one.
        const opened = await new Promise<boolean>((yes) => {
          to.onopen = () => { yes(true); };
          to.onclose = to.onerror = () => { yes(false); };
        });
        if (!opened) return new Response("refused", { status: 403 });
        to.onmessage = (e) => { data.early.push(e.data as string); };
        return self.upgrade(req, { data }) ? undefined : new Response("a WebSocket goes here", { status: 400 });
      }
      if (req.method === "GET") {
        if (url.pathname === "/demo.json") return o.demo === undefined ? new Response(null, { status: 404 }) : new Response(Bun.file(o.demo));
        const page = pages.answer(url);
        if (page !== null) return page;
        if (isShellPath(url.pathname)) return pages.shell();
      }
      const headers = new Headers(req.headers);
      headers.set("host", new URL(o.world).host);
      if (headers.has("origin")) headers.set("origin", o.world);
      return fetch(`${o.world}${url.pathname}${url.search}`, { method: req.method, headers, body: req.body, redirect: "manual", decompress: false } as RequestInit).catch(() => new Response("the world is not there", { status: 502 }));
    },
    websocket: {
      // The browser and the world both ping by themselves and close what's dead.
      idleTimeout: 0,
      sendPings: false,
      open(ws: ServerWebSocket<Pair>) {
        const { to, early } = ws.data;
        for (const m of early) ws.send(m);
        to.onmessage = (e) => { ws.send(e.data as string); };
        to.onclose = (e) => { ws.close(e.code === 1005 || e.code === 1006 ? 1012 : e.code, e.reason); };
        if (to.readyState !== WebSocket.OPEN) ws.close(1012);
      },
      message(ws, m) { ws.data.to.send(m); },
      close(ws) { ws.data.to.close(); },
    },
  });
  return {
    port: server.port ?? 0,
    stop: async () => {
      for (const w of watchers) w.close();
      await server.stop(true);
    },
  };
}

if (import.meta.main) {
  const { values } = parseArgs({ options: { port: { type: "string", default: "8080" }, world: { type: "string", default: "http://127.0.0.1:8790" }, minify: { type: "boolean", default: false }, demo: { type: "string" } } });
  const { port } = await servePages({ port: Number(values.port), world: values.world, minify: values.minify, watch: !values.minify, ...(values.demo === undefined ? {} : { demo: values.demo }) });
  console.log(`http://127.0.0.1:${String(port)}`);
}
