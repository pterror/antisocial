/**
 * The two ways to run a node.
 *
 * - `serveRelay`: a relay alone, keeping what it takes in its data directory (`store.ts`). This is what a self-hosted
 *   or hosted node runs; devices anywhere connect to it over WebSocket.
 * - `serveDemo`: one process with a relay, four devices connected to it over WebSocket, and the web
 *   UI looking through any one device at a time. The scenario is made again at every start; with
 *   `data`, the relay's ops and blobs and the node's accounts are kept there across restarts.
 *
 * Both answer `GET /version` with what they speak, for update tooling and for peers to check.
 */
import { join } from "node:path";
import { adminSocket, serveAdmin } from "./accounts/admin.ts";
import { hosted } from "./accounts/hosted.ts";
import { api } from "./http.ts";
import { makePreviews } from "./preview.ts";
import { PROTOCOL } from "./protocol.ts";
import { startRelay } from "./relay.ts";
import { notifyReady } from "./notify.ts";
import { FORMAT, READS } from "./store.ts";
import { uiRoutes, type UiFiles } from "./ui.ts";
import { buildWorld, followAnnouncements } from "./world.ts";
import { startAnnouncer, type Announcer } from "./programs/announcer.ts";
import pkg from "../package.json" with { type: "json" };

export const VERSION = pkg.version;

export interface Running {
  url: string;
  /** The node's setup link when it started with no owner; only a node that serves accounts has one. */
  setupLink?: string | null;
  /** The demo's announcement program, where it runs. */
  announcer?: Announcer | null;
  stop(): Promise<void>;
}

const about = () => Response.json({ version: VERSION, protocol: { speaks: PROTOCOL, oldest: 1 }, data: { writes: FORMAT, reads: READS } });

export function serveRelay(o: { port: number; data: string | undefined }): Running {
  const relay = startRelay({
    port: o.port,
    data: o.data,
    http: (url) => (url.pathname === "/version" ? about() : url.pathname === "/healthz" ? new Response("ok") : null),
    // The core takes nothing more once its store has failed; a new process opens it again.
    failed: () => process.exit(1),
  });
  console.log(`antisocial-network ${VERSION} relay: ${relay.url} (data: ${o.data ?? "in memory"})`);
  // The data is open by now, so the relay serves everything it has.
  notifyReady("serving");
  return { url: relay.url, stop: () => relay.stop() };
}

export async function serveDemo(o: { port: number; ui: UiFiles; env?: Record<string, string | undefined>; data?: string }): Promise<Running> {
  const scenario = await buildWorld(0, o.data === undefined ? {} : { data: join(o.data, "relay"), failed: () => process.exit(1) });
  const env = o.env ?? process.env;
  const ui = uiRoutes(o.ui, VERSION);
  const origin = env.ORIGIN ?? `http://localhost:${String(o.port)}`;
  const node = await hosted({ relay: scenario.relay.url, ...(o.data === undefined ? {} : { data: join(o.data, "accounts") }), origin, shell: ui.shell, version: VERSION, env, others: [...scenario.devices.values()] });
  // PREVIEWS=off: no link previews (the only outbound calls the node makes). PREVIEW_PRIVATE=1 lets them reach private addresses and PREVIEW_HOSTS (comma-separated) limits them to those hosts, for a local test server.
  const previewHosts = env.PREVIEW_HOSTS?.split(",").map((h) => h.trim()).filter((h) => h !== "");
  const previews = env.PREVIEWS === "off" ? {} : { previews: makePreviews({ allowPrivate: env.PREVIEW_PRIVATE === "1", ...(previewHosts === undefined ? {} : { hosts: previewHosts }) }) };
  const answer = api({ ...scenario, ...previews, hosted: { device: node.device, mayActAs: node.routes.mayActAs, inviteLink: node.inviteLink, invitesTo: node.invitesTo, revokeInviteTo: node.revokeInviteTo, paused: node.paused } });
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
  const setupLink = await node.setupLink();
  if (setupLink !== null) console.log(`Set up this node: open ${setupLink}\n  It works once and makes the owner's account. A new one, cancelling this: antisocial-network admin setup-link`);
  const admin = serveAdmin(adminSocket(server.port ?? o.port, env), node);
  const announcer = env.ANNOUNCER === "off" ? null : await announce(`http://localhost:${String(server.port)}`, origin, scenario);
  return {
    url: `http://localhost:${String(server.port)}`,
    setupLink,
    announcer,
    stop: async () => {
      announcer?.stop();
      await admin.stop();
      for (const d of scenario.devices.values()) d.close();
      node.device.close();
      node.close();
      await scenario.relay.stop();
      await server.stop(true);
    },
  };
}

/**
 * The demo's announcement channel gets its program: Priya, its admin, makes an invite granting read
 * and `broadcast` on it, through the same API as the page, and the program joins with it as any
 * outside program would, over HTTP. Then the seed's follow and published message are made.
 * ANNOUNCER=off leaves it out.
 */
async function announce(base: string, origin: string, scenario: Awaited<ReturnType<typeof buildWorld>>): Promise<Announcer> {
  const entry = (key: string) => scenario.directory.entries.find((e) => e.key === key)?.id ?? "";
  const q = new URLSearchParams({ device: "priya's phone", as: entry("priya") }).toString();
  const made = (await (await fetch(`${base}/api/invite?${q}`, { method: "POST", body: JSON.stringify({ scope: entry("announcements"), roles: ["read", "broadcast"], lasts: 60_000 }) })).json()) as { ok: boolean; link?: string; reason?: string };
  if (!made.ok || made.link === undefined) throw new Error(`the announcement channel's invite: ${made.reason ?? "no link"}`);
  const program = await startAnnouncer({ base, origin, invite: made.link, refused: (where, reason) => { console.warn(`announcements: refused in ${where}: ${reason}`); } });
  await followAnnouncements(scenario, program.being);
  return program;
}
