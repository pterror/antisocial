/**
 * A relay: a World like any other replica, served over WebSocket. It holds what devices push to it,
 * serves a scope only to whoever proves read access to it (checked by the core), and forwards new
 * ops to subscribers, rechecking access on every forward (also the core).
 *
 * Items born in a container are scopes of their own, so the core's per-scope subscriptions don't
 * carry them. The relay keeps, per container, who subscribed with which proof, and forwards each new
 * item that belongs there (the core's `belongsIn`) to those of them who may read it.
 */
import type { Server, ServerWebSocket } from "bun";
import { World, type Proof } from "./core.ts";
import { decode, encode, Kind, ProtocolError, type Message } from "./protocol.ts";

interface Session {
  name: string;
}

export interface Relay {
  world: World;
  url: string;
  stop(): Promise<void>;
}

/** Newest items served per `items` request at most, whatever is asked. */
const MAX_ITEMS = 500;

export function startRelay(port = 0): Relay {
  const world = new World("relay");
  const sockets = new Map<string, ServerWebSocket<Session>>();
  const itemSubscribers = new Map<string, Map<string, Proof>>();
  let next = 0;

  const send = (to: string, body: Uint8Array): void => {
    sockets.get(to)?.send(encode({ kind: Kind.forward, id: 0, header: {}, body }));
  };

  const flush = (): void => {
    for (const out of world.drainOutbox().ops) send(out.to, out.wire);
  };

  const forwardItem = (item: string, container: string): void => {
    if (world.belongsIn(item) !== true) return;
    for (const [to, proof] of itemSubscribers.get(container) ?? []) {
      const wire = world.serveSinceWire(item, proof, []);
      if (wire !== undefined) send(to, wire);
    }
  };

  const itemsOf = (container: string, proof: Proof, n: number): Uint8Array => {
    const parts = world
      .newestIn(container, Math.min(n, MAX_ITEMS))
      .filter((item) => world.belongsIn(item) === true)
      .map((item) => world.serveSinceWire(item, proof, []))
      .filter((w): w is Uint8Array => w !== undefined);
    // Framed op lists concatenate into one framed list.
    const out = new Uint8Array(parts.reduce((len, p) => len + p.length, 0));
    let at = 0;
    for (const p of parts) {
      out.set(p, at);
      at += p.length;
    }
    return out;
  };

  const answer = (m: Message, ws: ServerWebSocket<Session>): Message | null => {
    const reply = (kind: Kind, body: Uint8Array = new Uint8Array()): Message => ({ kind, id: m.id, header: {}, body });
    const needScopeAndProof = (): { scope: string; proof: Proof } => {
      const { scope, proof } = m.header;
      if (scope === undefined || proof === undefined) throw new ProtocolError("this request needs a scope and a proof");
      return { scope, proof };
    };
    switch (m.kind) {
      case Kind.push:
        world.receiveWire(m.body);
        if (m.header.item !== undefined && m.header.in !== undefined) forwardItem(m.header.item, m.header.in);
        return null;
      case Kind.pull: {
        const { scope, proof } = needScopeAndProof();
        const wire = world.serveSinceWire(scope, proof, m.header.heads ?? []);
        return wire === undefined ? reply(Kind.denied) : reply(Kind.ops, wire);
      }
      case Kind.subscribe: {
        const { scope, proof } = needScopeAndProof();
        if (!world.acceptSubscriber(ws.data.name, scope, proof, m.header.heads ?? [])) return reply(Kind.denied);
        const subs = itemSubscribers.get(scope) ?? new Map<string, Proof>();
        subs.set(ws.data.name, proof);
        itemSubscribers.set(scope, subs);
        return reply(Kind.ok);
      }
      case Kind.items: {
        const { scope, proof } = needScopeAndProof();
        if (!world.canRead(scope, proof)) return reply(Kind.denied);
        return reply(Kind.ops, itemsOf(scope, proof, m.header.n ?? MAX_ITEMS));
      }
      case Kind.blob: {
        if (m.header.hash === undefined) throw new ProtocolError("a blob needs its hash");
        if (!world.takeBlob(m.header.hash, m.body)) throw new ProtocolError("blob doesn't match its hash");
        return null;
      }
      case Kind.getBlob: {
        const { scope, proof } = needScopeAndProof();
        if (m.header.hash === undefined) throw new ProtocolError("getBlob needs a hash");
        const bytes = world.serveBlob(m.header.hash, scope, proof);
        return bytes === undefined ? reply(Kind.denied) : reply(Kind.ops, bytes);
      }
      case Kind.peek: {
        if (m.header.scope === undefined) throw new ProtocolError("peek needs a scope");
        const wire = world.genesisWire(m.header.scope);
        return wire === undefined ? reply(Kind.denied) : reply(Kind.ops, wire);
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
        for (const subs of itemSubscribers.values()) subs.delete(ws.data.name);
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
