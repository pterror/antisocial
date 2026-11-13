#!/usr/bin/env bun
/**
 *   antisocial-network relay [--port 8788] [--data ./data/relay.log] [--skip-memory-check]
 *                                                                      a relay node (also: PORT, DATA)
 *   antisocial-network demo  [--port 8787]                             the in-memory demo with its web UI
 *   antisocial-network version                                         what this build speaks, as JSON
 */
import { parseArgs } from "node:util";
import { PROTOCOL } from "./protocol.ts";
import { serveDemo, serveRelay, VERSION, type Running } from "./server.ts";
import { memoryAvailable, refusal } from "./memory.ts";
import { FORMAT, READS } from "./store.ts";
import { buildUi, type UiFiles } from "./ui.ts";

/** Runs the command line; a packaged binary passes the UI it embedded. */
export async function main(argv: string[], embedded?: UiFiles): Promise<void> {
  const { positionals, values } = parseArgs({ args: argv, allowPositionals: true, options: { port: { type: "string" }, data: { type: "string" }, "skip-memory-check": { type: "boolean" } } });
  const [command = "demo"] = positionals;
  const port = (fallback: number) => Number(values.port ?? process.env.PORT ?? fallback);
  let running: Running;
  switch (command) {
    case "relay": {
      const data = values.data ?? process.env.DATA;
      const no = data === undefined || values["skip-memory-check"] === true ? null : refusal(data, memoryAvailable());
      if (no !== null) {
        console.error(no);
        // 78 (EX_CONFIG): the units say not to restart on it, since starting again can't help.
        process.exit(78);
      }
      running = serveRelay({ port: port(8788), data });
      break;
    }
    case "demo":
      running = await serveDemo({ port: port(8787), ui: embedded ?? (await buildUi()) });
      break;
    case "version":
      console.log(JSON.stringify({ version: VERSION, protocol: PROTOCOL, data: { writes: FORMAT, reads: READS } }));
      return;
    default:
      console.error(`unknown command ${command}; use relay, demo or version`);
      process.exit(2);
  }
  const shutdown = async () => {
    await running.stop();
    process.exit(0);
  };
  process.on("SIGINT", () => void shutdown());
  process.on("SIGTERM", () => void shutdown());
}

if (import.meta.main) await main(process.argv.slice(2));
