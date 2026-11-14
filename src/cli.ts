#!/usr/bin/env bun
/**
 *   antisocial-network relay [--port 8788] [--data ./data/relay]       a relay node (also: PORT, DATA)
 *   antisocial-network demo  [--port 8787] [--data ./data/demo]        the demo with its web UI; accounts and ops kept in --data
 *   antisocial-network version                                         what this build speaks, as JSON
 *   antisocial-network admin setup-link [--port 8787]                  a new setup link for a node with no owner
 *   antisocial-network admin invite [--port 8787] [--uses 1] [--days 7]   an invite to the node, as the operator
 *                                    (both ask the running node through its admin socket; also ADMIN_SOCKET)
 */
import { parseArgs } from "node:util";
import { adminSocket, askAdmin } from "./accounts/admin.ts";
import { DAY, LIFETIME } from "./accounts/lifetimes.ts";
import { PROTOCOL } from "./protocol.ts";
import { serveDemo, serveRelay, VERSION, type Running } from "./server.ts";
import { FORMAT, READS, StoreError } from "./store.ts";
import { buildUi, type UiFiles } from "./ui.ts";

/** Runs the command line; a packaged binary passes the UI it embedded. */
export async function main(argv: string[], embedded?: UiFiles): Promise<void> {
  const { positionals, values } = parseArgs({ args: argv, allowPositionals: true, options: { port: { type: "string" }, data: { type: "string" }, uses: { type: "string" }, days: { type: "string" } } });
  const [command = "demo"] = positionals;
  const port = (fallback: number) => Number(values.port ?? process.env.PORT ?? fallback);
  let running: Running;
  switch (command) {
    case "relay":
      running = unopenable(() => serveRelay({ port: port(8788), data: values.data ?? process.env.DATA }));
      break;
    case "demo":
      running = await unopenable(async () => serveDemo({ port: port(8787), ui: embedded ?? (await buildUi()), data: values.data ?? process.env.DATA }));
      break;
    case "admin": {
      const [, what] = positionals;
      if (what !== "setup-link" && what !== "invite") {
        console.error("use admin setup-link or admin invite");
        process.exit(2);
      }
      const body = what === "invite" ? { maxUses: Number(values.uses ?? 1), lasts: Number(values.days ?? LIFETIME.invite / DAY) * DAY } : {};
      const r = await askAdmin(adminSocket(port(8787)), what, body).catch((e: unknown): { status: number; body: Record<string, unknown> } => ({ status: 0, body: { error: `no node answered at ${adminSocket(port(8787))}: ${e instanceof Error ? e.message : String(e)}` } }));
      if (typeof r.body.link === "string") console.log(r.body.link);
      else {
        console.error(typeof r.body.error === "string" ? r.body.error : JSON.stringify(r.body));
        process.exit(1);
      }
      return;
    }
    case "version":
      console.log(JSON.stringify({ version: VERSION, protocol: PROTOCOL, data: { writes: FORMAT, reads: READS } }));
      return;
    default:
      console.error(`unknown command ${command}; use relay, demo, admin or version`);
      process.exit(2);
  }
  const shutdown = async () => {
    await running.stop();
    process.exit(0);
  };
  process.on("SIGINT", () => void shutdown());
  process.on("SIGTERM", () => void shutdown());
}

/** Runs `start`, ending the process with 78 (EX_CONFIG) when its data is in a format this version can't open: the units don't restart on 78, since starting again can't help. */
function unopenable<T>(start: () => T): T {
  const refuse = (e: unknown): never => {
    if (!(e instanceof StoreError)) throw e;
    console.error(`not starting: ${e.message}`);
    process.exit(78);
  };
  try {
    const r = start();
    return (r instanceof Promise ? r.catch(refuse) : r) as T;
  } catch (e) {
    return refuse(e);
  }
}

if (import.meta.main) await main(process.argv.slice(2));
