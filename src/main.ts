/**
 * One process: the relay, four devices connected to it over WebSocket, and a web UI that looks
 * through any one device at a time. The UI is a view; every write it asks for goes through a
 * device's replica and on to the relay as signed ops.
 */
import { ActionError, parseAction, perform } from "./actions.ts";
import { DeviceError, type Device } from "./device.ts";
import type { Identity } from "./core.ts";
import { decode } from "./kinds.ts";
import { backlinks, chain, feed, graph, here, items, mutual, view, type Projection } from "./views.ts";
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

class BadRequest extends Error {}

function deviceFrom(url: URL): Device {
  const name = url.searchParams.get("device");
  const device = name === null ? undefined : scenario.devices.get(name);
  if (!device) throw new BadRequest(`no device ${String(name)}`);
  return device;
}

function param(url: URL, k: string): string {
  const v = url.searchParams.get(k);
  if (v === null || v === "") throw new BadRequest(`missing ${k}`);
  return v;
}

const json = (body: unknown, status = 200): Response => Response.json(body, { status });

function readerFrom(url: URL): { device: Device; reader: Identity } {
  const device = deviceFrom(url);
  const as = param(url, "as");
  if (!device.beings.has(as)) throw new BadRequest(`${device.name} holds no key for ${as}`);
  return { device, reader: device.identity(as) };
}

function depthFrom(url: URL): number {
  const d = Number(url.searchParams.get("depth") ?? "1");
  if (!Number.isInteger(d) || d < 0 || d > 6) throw new BadRequest("depth must be 0 to 6");
  return d;
}

/** A generic projection, by name, as ids and those things viewed to `depth`. */
function project(device: Device, reader: Identity, url: URL): Projection {
  const fn = param(url, "fn");
  const n = Number(url.searchParams.get("n") ?? "50");
  const things = (ids: string[]): Projection => ({ ids, things: ids.map((i) => view(device, reader, i, depthFrom(url))) });
  switch (fn) {
    case "items":
      return things(items(device, reader, param(url, "scope")));
    case "feed":
      return things(feed(device, reader, param(url, "scope"), param(url, "rel"), n));
    case "chain":
      return things(chain(device, param(url, "scope"), param(url, "rel")));
    case "backlinks":
      return things(backlinks(device, param(url, "scope"), url.searchParams.get("rel") ?? undefined));
    case "held":
      return things(device.world.heldScopes().filter((s) => !device.refusedHere.has(s) && device.world.state(s)?.kind === param(url, "kind")));
    case "mutual":
      return things(mutual(device, param(url, "scope"), param(url, "rel")));
    case "graph": {
      const g = graph(device, reader, param(url, "scope"), param(url, "kind"), param(url, "rel"));
      return { ...things(g.nodes), edges: g.edges, outside: g.outside };
    }
    default:
      throw new BadRequest(`no projection ${fn}`);
  }
}

async function api(req: Request, url: URL): Promise<Response> {
  switch (url.pathname) {
    case "/api/devices":
      return json({
        devices: [...scenario.devices.values()].map((d) => here(d)),
        directory: scenario.directory.entries,
      });
    case "/api/here":
      return json(here(deviceFrom(url)));
    case "/api/view": {
      const { device, reader } = readerFrom(url);
      return json(view(device, reader, param(url, "scope"), depthFrom(url)));
    }
    case "/api/project": {
      const { device, reader } = readerFrom(url);
      return json(project(device, reader, url));
    }
    case "/api/blob": {
      const { device, reader } = readerFrom(url);
      const scope = param(url, "scope");
      await device.fetchBlobs(scope, reader);
      const typed = device.world.state(scope);
      const ref = typed?.props[param(url, "prop")];
      const bytes = ref === undefined ? undefined : device.world.openBlob(scope, ref);
      const decoded = typed ? decode(typed.kind, typed.props) : null;
      const type = decoded?.kind === "message" && decoded.image ? decoded.image.type : "application/octet-stream";
      return bytes === undefined ? json({ error: "no such blob here" }, 404) : new Response(new Blob([new Uint8Array(bytes)]), { headers: { "content-type": type, "cache-control": "max-age=3600" } });
    }
    case "/api/act": {
      if (req.method !== "POST") return json({ error: "POST only" }, 405);
      const device = deviceFrom(url);
      const as = param(url, "as");
      if (!device.beings.has(as)) throw new BadRequest(`${device.name} holds no key for ${as}`);
      return json(await perform(device, as, parseAction(await req.json())));
    }
    case "/api/meet": {
      if (req.method !== "POST") return json({ error: "POST only" }, 405);
      const a = deviceFrom(url);
      const other = scenario.devices.get(param(url, "with"));
      if (!other) throw new BadRequest("no such device to meet");
      const [mine] = a.beings.values();
      const [theirs] = other.beings.values();
      if (!mine || !theirs) throw new BadRequest("both devices need a being to read as");
      return json({ ok: true, moved: a.meet(other, mine, theirs) });
    }
    case "/api/events": {
      const device = deviceFrom(url);
      let stop = (): void => undefined;
      const stream = new ReadableStream<string>({
        start(controller) {
          controller.enqueue("retry: 1000\n\n");
          const off = device.onChange(() => {
            controller.enqueue("data: change\n\n");
          });
          stop = () => {
            off();
          };
        },
        cancel() {
          stop();
        },
      });
      return new Response(stream, { headers: { "content-type": "text/event-stream", "cache-control": "no-store" } });
    }
    default:
      return json({ error: "not found" }, 404);
  }
}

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
    try {
      return await api(req, url);
    } catch (e) {
      if (e instanceof BadRequest || e instanceof ActionError || e instanceof DeviceError || e instanceof SyntaxError) return json({ error: e.message }, 400);
      console.error(e);
      return json({ error: e instanceof Error ? e.message : String(e) }, 500);
    }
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
