/**
 * The operator's way into a running node: a Unix socket only the node's user can open (mode 0600,
 * in a directory made 0700 when the node makes it), so whoever can use it can already act as that
 * user and read the node's output, where the setup link is printed. The node keeps accounts in its own memory, so a command run
 * separately can't reach them any other way.
 *
 *   POST /setup-link                      a new setup link, cancelling the one before; 409 once there's an owner
 *   POST /invite {maxUses?, lasts?}       an invite to the node, made as the operator, granting nothing
 *
 * *Provisional:* the socket and its default path (DECISIONS-PROVISIONAL Round 12).
 */
import { chmodSync, existsSync, mkdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { LIFETIME } from "./lifetimes.ts";
import type { Hosted } from "./hosted.ts";

/** `ADMIN_SOCKET`, or one per port under the user's runtime directory. */
export function adminSocket(port: number, env: Record<string, string | undefined> = process.env): string {
  const given = env.ADMIN_SOCKET;
  if (given !== undefined && given !== "") return given;
  return join(env.XDG_RUNTIME_DIR ?? tmpdir(), "antisocial-network", `admin-${String(port)}.sock`);
}

export function serveAdmin(path: string, node: Pick<Hosted, "setupLink" | "inviteLink">): { stop: () => Promise<void> } {
  mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
  if (existsSync(path)) rmSync(path);
  const server = Bun.serve({
    unix: path,
    async fetch(req) {
      const url = new URL(req.url);
      if (req.method !== "POST") return Response.json({ error: "POST only" }, { status: 405 });
      if (url.pathname === "/setup-link") {
        const link = await node.setupLink();
        return link === null ? Response.json({ error: "this node has an owner; make an invite instead" }, { status: 409 }) : Response.json({ link });
      }
      if (url.pathname === "/invite") {
        const b = (await req.json().catch(() => ({}))) as Record<string, unknown>;
        const maxUses = typeof b.maxUses === "number" ? b.maxUses : 1;
        const lasts = typeof b.lasts === "number" ? b.lasts : LIFETIME.invite;
        return Response.json({ link: await node.inviteLink(null, { maxUses, lasts, grants: [], to: null }) });
      }
      return Response.json({ error: "not found" }, { status: 404 });
    },
  });
  chmodSync(path, 0o600);
  return {
    stop: async () => {
      await server.stop(true);
      rmSync(path, { force: true });
    },
  };
}

/** Asks the node at `path`; answers its JSON and status. */
export async function askAdmin(path: string, what: "setup-link" | "invite", body: object = {}): Promise<{ status: number; body: Record<string, unknown> }> {
  const r = await fetch(`http://localhost/${what}`, { method: "POST", body: JSON.stringify(body), headers: { "content-type": "application/json" }, unix: path });
  return { status: r.status, body: (await r.json()) as Record<string, unknown> };
}
