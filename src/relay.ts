/**
 * A relay: a World like any other replica, served over WebSocket. It holds what devices push to it,
 * serves a scope only to whoever proves read access to it (checked by the core), and forwards new
 * ops to subscribers, rechecking access on every forward (also the core). Signals it takes go the
 * same way, to each subscriber of their scope the core says may read it, and are never kept on disk.
 *
 * Items born in a container are scopes of their own, so the core's per-scope subscriptions don't
 * carry them. The relay keeps, per container, who subscribed with which proof, and forwards each new
 * item that belongs there (the core's `belongsIn`) to those of them who may read it.
 */
import type { Server, ServerWebSocket } from "bun";
import { World, type Proof } from "./core.ts";
import { newestAfter } from "./paging.ts";
import { decode, encode, Kind, PROTOCOL, ProtocolError, signalBody, signalOf, UnknownKind, type Message } from "./protocol.ts";
import { openData, type Blobs, type Formats } from "./store.ts";

interface Session {
  name: string;
  /** The protocol version agreed with this device; 1 until it says `hello`. */
  v: number;
}

export interface RelayOptions {
  port?: number;
  /** Where the relay keeps what it takes (`store.ts`); in memory only when absent. */
  data?: string;
  /** The newest protocol version to speak, for testing against older devices. */
  protocol?: number;
  /** The data formats this relay reads and writes, for testing a release before or after this one. */
  formats?: Formats;
  /** Told once if the data on disk fails; the relay then takes and serves nothing more, so the process should end and be started again. */
  failed?: (why: string) => void;
  /** Answers plain HTTP requests on the relay's port; null for "not here". */
  http?: (url: URL) => Response | null;
}

export interface Relay {
  world: World;
  url: string;
  /** Why the data on disk failed, if it did. */
  failed(): string | null;
  stop(): Promise<void>;
}

/** Newest items served per `items` request at most, whatever is asked. */
const MAX_ITEMS = 500;

export function startRelay(options: RelayOptions = {}): Relay {
  const data = options.data === undefined ? null : openData(options.data, "relay", options.formats);
  const world = data?.world ?? new World("relay");
  const blobs: Blobs | null = data?.blobs ?? null;
  const speaks = options.protocol ?? PROTOCOL;
  const sockets = new Map<string, ServerWebSocket<Session>>();
  const itemSubscribers = new Map<string, Map<string, Proof>>();
  let next = 0;
  let stopped: string | null = null;

  const halt = (why: string): void => {
    if (stopped !== null) return;
    stopped = why;
    console.error(`relay: the data on disk failed, so this relay takes and serves nothing more: ${why}`);
    for (const ws of sockets.values()) ws.close(1011, "the relay's storage failed");
    options.failed?.(why);
  };

  /** Makes what was just taken durable, before anything after it is answered. */
  const keep = (): void => {
    if (data === null) return;
    try {
      world.sync();
    } catch (e) {
      halt(e instanceof Error ? e.message : String(e));
    }
    const failed = world.failure();
    if (failed !== undefined) halt(failed);
  };

  const send = (to: string, body: Uint8Array): void => {
    sockets.get(to)?.send(encode({ kind: Kind.forward, id: 0, header: {}, body }));
  };

  const flush = (): void => {
    const { ops, signals } = world.drainOutbox();
    for (const out of ops) send(out.to, out.wire);
    for (const out of signals) {
      const ws = sockets.get(out.to);
      if (ws !== undefined && ws.data.v >= 3) ws.send(encode({ kind: Kind.signal, id: 0, header: {}, body: signalBody(out.signal) }));
    }
  };

  const forwardItem = (item: string, container: string): void => {
    if (world.belongsIn(item) !== true) return;
    for (const [to, proof] of itemSubscribers.get(container) ?? []) {
      const wire = world.serveSinceWire(item, proof, []);
      if (wire !== undefined) send(to, wire);
    }
  };

  const itemsOf = (container: string, proof: Proof, n: number, after: string | undefined): Uint8Array => {
    const parts = newestAfter(world, container, after, Math.min(n, MAX_ITEMS), (item) => world.belongsIn(item) === true)
      .ids.map((item) => world.serveSinceWire(item, proof, []))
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
        if (world.receiveWire(m.body) > 0) keep();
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
        return reply(Kind.ops, itemsOf(scope, proof, m.header.n ?? MAX_ITEMS, ws.data.v >= 2 ? m.header.after : undefined));
      }
      case Kind.blob: {
        if (m.header.hash === undefined) throw new ProtocolError("a blob needs its hash");
        if (!world.takeBlob(m.header.hash, m.body)) throw new ProtocolError("blob doesn't match its hash");
        blobs?.put(m.header.hash, m.body);
        return null;
      }
      case Kind.getBlob: {
        const { scope, proof } = needScopeAndProof();
        if (m.header.hash === undefined) throw new ProtocolError("getBlob needs a hash");
        const hash = m.header.hash;
        // The core keeps blobs only in memory, so one kept on disk is handed back to it before it judges the request.
        const kept = world.serveBlob(hash, scope, proof) === undefined ? blobs?.get(hash) : undefined;
        if (kept !== undefined) world.takeBlob(hash, kept);
        const bytes = world.serveBlob(hash, scope, proof);
        return bytes === undefined ? reply(Kind.denied) : reply(Kind.ops, bytes);
      }
      case Kind.peek: {
        if (m.header.scope === undefined) throw new ProtocolError("peek needs a scope");
        const wire = world.genesisWire(m.header.scope);
        return wire === undefined ? reply(Kind.denied) : reply(Kind.ops, wire);
      }
      case Kind.signal:
        if (ws.data.v < 3) throw new UnknownKind(m.id, m.kind);
        world.receiveSignal(signalOf(m.body));
        return null;
      case Kind.signals: {
        if (ws.data.v < 3) throw new UnknownKind(m.id, m.kind);
        const { scope, proof } = needScopeAndProof();
        if (!world.canRead(scope, proof)) return reply(Kind.denied);
        return reply(Kind.signals, new TextEncoder().encode(JSON.stringify(world.liveSignals(scope))));
      }
      case Kind.sync:
        return reply(Kind.ok);
      case Kind.hello: {
        if (speaks < 2) throw new UnknownKind(m.id, m.kind);
        ws.data.v = Math.min(speaks, m.header.v ?? 1);
        return { kind: Kind.ok, id: m.id, header: { v: ws.data.v }, body: new Uint8Array() };
      }
      case Kind.ops:
      case Kind.denied:
      case Kind.ok:
      case Kind.forward:
      case Kind.unsupported:
        throw new ProtocolError("a relay doesn't take answers");
    }
  };

  const server: Server<Session> = Bun.serve<Session>({
    port: options.port ?? 0,
    fetch(req, srv) {
      if (stopped !== null) return new Response(`the relay's storage failed: ${stopped}`, { status: 503 });
      if (srv.upgrade(req, { data: { name: `device-${String(next++)}`, v: 1 } })) return undefined;
      return options.http?.(new URL(req.url)) ?? new Response("a relay: connect over WebSocket", { status: 426 });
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
        if (stopped !== null) return;
        try {
          const bytes = typeof raw === "string" ? new TextEncoder().encode(raw) : new Uint8Array(raw);
          const out = answer(decode(bytes), ws);
          if (out) ws.send(encode(out));
        } catch (e) {
          const failed = world.failure();
          if (failed !== undefined) {
            halt(failed);
            return;
          }
          if (e instanceof UnknownKind && speaks >= 2) {
            ws.send(encode({ kind: Kind.unsupported, id: e.id, header: {}, body: new Uint8Array() }));
            return;
          }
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
    failed: () => stopped,
    stop: () => server.stop(true),
  };
}
