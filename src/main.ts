/**
 * One process: the relay, four devices connected to it over WebSocket, and a web UI that looks
 * through any one device at a time. The UI is a view; every write it asks for goes through a
 * device's replica and on to the relay as signed ops.
 */
import { ActionError, parseAction, perform } from "./actions.ts";
import { DeviceError, type Device } from "./device.ts";
import { here, view } from "./views.ts";
import { buildWorld } from "./world.ts";

const port = Number(process.env.PORT ?? 8787);
const scenario = await buildWorld();

const built = await Bun.build({ entrypoints: [new URL("../public/app.ts", import.meta.url).pathname], target: "browser", minify: false });
if (!built.success) throw new AggregateError(built.logs, "building the UI failed");
const [bundle] = built.outputs;
if (!bundle) throw new Error("building the UI produced nothing");
const appJs = await bundle.text();
const indexHtml = Bun.file(new URL("../public/index.html", import.meta.url));
const styleCss = Bun.file(new URL("../public/style.css", import.meta.url));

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

async function api(req: Request, url: URL): Promise<Response> {
  switch (url.pathname) {
    case "/api/devices":
      return json({
        devices: [...scenario.devices.values()].map((d) => here(d)),
        directory: scenario.directory.entries,
      });
    case "/api/here":
      return json(here(deviceFrom(url)));
    case "/api/view":
      {
        const device = deviceFrom(url);
        return json(view(device, device.identity(param(url, "as")), param(url, "scope"), 3));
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
    if (url.pathname === "/style.css") return new Response(styleCss, { headers: { "content-type": "text/css" } });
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
