/**
 * The two ways to run a node.
 *
 * - `serveRelay`: a relay alone, keeping what it takes in a data file. This is what a self-hosted
 *   or hosted node runs; devices anywhere connect to it over WebSocket.
 * - `serveDemo`: one process with a relay, four devices connected to it over WebSocket, and the web
 *   UI looking through any one device at a time. Everything is in memory and rebuilt at start.
 *
 * Both answer `GET /version` with what they speak, for update tooling and for peers to check.
 */
import { hosted } from "./accounts/hosted.ts";
import { api } from "./http.ts";
import { PROTOCOL } from "./protocol.ts";
import { startRelay } from "./relay.ts";
import { notifyReady } from "./notify.ts";
import { FORMAT, READS } from "./store.ts";
import { uiRoutes, type UiFiles } from "./ui.ts";
import { buildWorld } from "./world.ts";
import pkg from "../package.json" with { type: "json" };

export const VERSION = pkg.version;

export interface Running {
  url: string;
  stop(): Promise<void>;
}

const about = () => Response.json({ version: VERSION, protocol: { speaks: PROTOCOL, oldest: 1 }, data: { writes: FORMAT, reads: READS } });

export function serveRelay(o: { port: number; data: string | undefined }): Running {
  const relay = startRelay({
    port: o.port,
    data: o.data,
    http: (url) => (url.pathname === "/version" ? about() : url.pathname === "/healthz" ? new Response("ok") : null),
  });
  console.log(`antisocial-network ${VERSION} relay: ${relay.url} (data: ${o.data ?? "in memory"})`);
  // The log is replayed by now, so the relay serves everything it has.
  notifyReady("serving");
  return { url: relay.url, stop: () => relay.stop() };
}

export async function serveDemo(o: { port: number; ui: UiFiles; env?: Record<string, string | undefined> }): Promise<Running> {
  const scenario = await buildWorld();
  const env = o.env ?? process.env;
  const node = await hosted({ relay: scenario.relay.url, origin: env.ORIGIN ?? `http://localhost:${String(o.port)}`, page: o.ui.account, env });
  const answer = api({ ...scenario, hosted: { device: node.device, mayActAs: node.routes.mayActAs } });
  const ui = uiRoutes(o.ui, VERSION);
  const server = Bun.serve({
    port: o.port,
    idleTimeout: 0,
    async fetch(req, server) {
      const url = new URL(req.url);
      if (url.pathname === "/version") return about();
      return ui(url) ?? (await node.routes.answer(req, server.requestIP(req)?.address ?? "unknown")) ?? answer(req);
    },
  });
  console.log(`antisocial-network ${VERSION} demo: http://localhost:${String(server.port)}  (relay at ${scenario.relay.url})`);
  return {
    url: `http://localhost:${String(server.port)}`,
    stop: async () => {
      for (const d of scenario.devices.values()) d.close();
      node.device.close();
      await scenario.relay.stop();
      await server.stop(true);
    },
  };
}
