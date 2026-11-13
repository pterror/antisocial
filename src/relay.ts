/**
 * A relay: a World like any other replica, served over WebSocket. It holds what devices push to it,
 * serves a scope only to whoever proves read access to it (checked by the core), and forwards new
 * ops to subscribers, rechecking access on every forward (also the core).
 */
import type { Server, ServerWebSocket } from "bun";
import { World } from "./core.ts";
import { decode, encode, Kind, ProtocolError, type Message } from "./protocol.ts";

interface Session {
  name: string;
}

export interface Relay {
  world: World;
  url: string;
  stop(): Promise<void>;
}

export function startRelay(port = 0): Relay {
  const world = new World("relay");
  const sockets = new Map<string, ServerWebSocket<Session>>();
  let next = 0;

  const flush = (): void => {
    for (const out of world.drainOutbox().ops) {
      sockets.get(out.to)?.send(encode({ kind: Kind.forward, id: 0, header: {}, body: out.wire }));
    }
  };

  const answer = (m: Message, ws: ServerWebSocket<Session>): Message | null => {
    const reply = (kind: Kind, body: Uint8Array = new Uint8Array()): Message => ({ kind, id: m.id, header: {}, body });
    switch (m.kind) {
      case Kind.push:
        world.receiveWire(m.body);
        return null;
      case Kind.pull: {
        const { scope, proof } = m.header;
        if (scope === undefined || proof === undefined) throw new ProtocolError("pull needs a scope and a proof");
        const wire = world.serveSinceWire(scope, proof, m.header.heads ?? []);
        return wire === undefined ? reply(Kind.denied) : reply(Kind.ops, wire);
      }
      case Kind.subscribe: {
        const { scope, proof } = m.header;
        if (scope === undefined || proof === undefined) throw new ProtocolError("subscribe needs a scope and a proof");
        return reply(world.acceptSubscriber(ws.data.name, scope, proof, m.header.heads ?? []) ? Kind.ok : Kind.denied);
      }
      case Kind.sync:
        return reply(Kind.ok);
      case Kind.ops:
      case Kind.denied:
      case Kind.ok:
      case Kind.forward:
        throw new ProtocolError("a relay doesn't take answers");
    }
  };

  const server: Server<Session> = Bun.serve<Session>({
    port,
    fetch(req, srv) {
      if (srv.upgrade(req, { data: { name: `device-${String(next++)}` } })) return undefined;
      return new Response("a relay: connect over WebSocket", { status: 426 });
    },
    websocket: {
      open(ws) {
        sockets.set(ws.data.name, ws);
      },
      close(ws) {
        sockets.delete(ws.data.name);
      },
      message(ws, raw) {
        try {
          const bytes = typeof raw === "string" ? new TextEncoder().encode(raw) : new Uint8Array(raw);
          const out = answer(decode(bytes), ws);
          if (out) ws.send(encode(out));
        } catch (e) {
          // A malformed message ends that connection only; the relay keeps serving everyone else.
          console.error(`relay: closing ${ws.data.name}:`, e instanceof Error ? e.message : e);
          ws.close(1008, "protocol error");
        }
        flush();
      },
    },
  });

  return {
    world,
    url: `ws://localhost:${String(server.port)}`,
    stop: () => server.stop(true),
  };
}
