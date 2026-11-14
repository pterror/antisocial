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
import { adminSocket, serveAdmin } from "./accounts/admin.ts";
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
  /** The node's setup link when it started with no owner; only a node that serves accounts has one. */
  setupLink?: string | null;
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
  const ui = uiRoutes(o.ui, VERSION);
  const node = await hosted({ relay: scenario.relay.url, origin: env.ORIGIN ?? `http://localhost:${String(o.port)}`, shell: ui.shell, version: VERSION, env, others: [...scenario.devices.values()] });
  const answer = api({ ...scenario, hosted: { device: node.device, mayActAs: node.routes.mayActAs, inviteLink: node.inviteLink } });
  const server = Bun.serve({
    port: o.port,
    idleTimeout: 0,
    async fetch(req, server) {
      const url = new URL(req.url);
      if (url.pathname === "/version") return about();
      return ui.answer(url) ?? (await node.routes.answer(req, server.requestIP(req)?.address ?? "unknown")) ?? answer(req);
    },
  });
  console.log(`antisocial-network ${VERSION} demo: http://localhost:${String(server.port)}  (relay at ${scenario.relay.url})`);
  // Accounts are kept only in memory, so every start is a node with no owner.
  const setupLink = await node.setupLink();
  if (setupLink !== null) console.log(`Set up this node: open ${setupLink}\n  It works once and makes the owner's account. A new one, cancelling this: antisocial-network admin setup-link`);
  const admin = serveAdmin(adminSocket(server.port ?? o.port, env), node);
  return {
    url: `http://localhost:${String(server.port)}`,
    setupLink,
    stop: async () => {
      await admin.stop();
      for (const d of scenario.devices.values()) d.close();
      node.device.close();
      await scenario.relay.stop();
      await server.stop(true);
    },
  };
}
