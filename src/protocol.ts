/**
 * The relay protocol between a device and a relay. One binary message per WebSocket frame:
 *
 *   u8 kind | u32 request id | u32 header length | header (UTF-8 JSON) | body (framed wire-form ops)
 *
 * Ops always travel in the core's wire form and are never decoded on the way. The header carries only
 * what the core asks for alongside them (a scope, a read proof, heads), all strings.
 *
 * Versions. A device opens with `hello` naming the newest version it speaks; the relay answers `ok`
 * with the version both will use (the lower of the two). Version 1 had no `hello`: a version 1 relay
 * closes the connection on it with code 1008 (policy violation), and a device then reconnects and
 * speaks version 1; any other close is a lost connection (src/link.ts). A relay treats a
 * device that never says `hello` as version 1. From version 2 on, a request kind a peer doesn't know
 * is answered `unsupported` and the connection stays open, and header fields it doesn't know are
 * ignored, so a field whose meaning a peer must not miss is only sent once `hello` has agreed a
 * version that has it.
 */
import type { Proof, Signal } from "./core.ts";

export const Kind = {
  /** device -> relay: take these ops. No answer. */
  push: 1,
  /** device -> relay: what of `scope` do you have past `heads`? Answered by `ops` or `denied`. */
  pull: 2,
  /** device -> relay: forward me new ops of `scope`. Answered by `ok` or `denied`. */
  subscribe: 3,
  ops: 4,
  denied: 5,
  ok: 6,
  /** relay -> device, unasked: ops of a scope the device subscribed to. */
  forward: 7,
  /** device -> relay: answered by `ok` once everything sent before it on this connection is taken. */
  sync: 8,
  /**
   * device -> relay: the newest `n` items born in `scope` that the proof may read and that really
   * belong there (judged by the core), each with its ops. Answered by `ops`.
   */
  items: 9,
  /** device -> relay: take this blob (`hash`). No answer. */
  blob: 10,
  /** device -> relay: blob `hash`, attached to `scope`, for a reader of `scope`. Answered by `ops` (the bytes) or `denied`. */
  getBlob: 11,
  /** device -> relay: the genesis of `scope`, served to anyone with its id (enough to write to it). Answered by `ops` or `denied`. */
  peek: 12,
  /** device -> relay: the newest version the device speaks (`v`). Answered by `ok` with the agreed `v`. Since version 2. */
  hello: 13,
  /** Answer to a request kind the peer doesn't know. Since version 2. */
  unsupported: 14,
  /**
   * A signal (presence, typing): the core's signed `Signal` as JSON in the body. device -> relay:
   * take it, no answer. relay -> device, unasked: a signal of a scope the device subscribed to,
   * which the core judged that subscription may read. Never sent again after a lost connection.
   * Since version 3.
   */
  signal: 15,
  /** device -> relay: the live signals of `scope` that the proof may read. Answered by `signals` (a JSON list in the body) or `denied`. Since version 3. */
  signals: 16,
} as const;
export type Kind = (typeof Kind)[keyof typeof Kind];

/**
 * The newest protocol version this code speaks. 2 added `hello`, `unsupported`, and `after` on
 * `items`; 3 added `signal` and `signals`.
 */
export const PROTOCOL = 3;

export interface Header {
  scope?: string;
  proof?: Proof;
  heads?: string[];
  /** How many items, for `items`. */
  n?: number;
  /** On `items`: start after this item, the last of the page before (newest first). Since version 2. */
  after?: string;
  /** On `hello` and its answer: a protocol version. */
  v?: number;
  hash?: string;
  /**
   * On a push: the item this push brings and the container it says it was born in, so the relay can
   * forward it to that container's subscribers. The relay forwards only items the core says belong
   * somewhere and the subscriber may read; a wrong container only misroutes a readable item, which
   * the receiver's own index then files where it really belongs.
   */
  item?: string;
  in?: string;
}

export interface Message {
  kind: Kind;
  id: number;
  header: Header;
  body: Uint8Array;
}

const kinds = new Set<number>(Object.values(Kind));

export function encode(m: Message): Uint8Array {
  const header = new TextEncoder().encode(JSON.stringify(m.header));
  const out = new Uint8Array(9 + header.length + m.body.length);
  const view = new DataView(out.buffer);
  view.setUint8(0, m.kind);
  view.setUint32(1, m.id, true);
  view.setUint32(5, header.length, true);
  out.set(header, 9);
  out.set(m.body, 9 + header.length);
  return out;
}

export class ProtocolError extends Error {}

/** A message of a kind this version doesn't know; `id` is its request id, to answer `unsupported` to. */
export class UnknownKind extends ProtocolError {
  constructor(
    readonly id: number,
    kind: number,
  ) {
    super(`unknown message kind ${String(kind)}`);
  }
}

export function decode(bytes: Uint8Array): Message {
  if (bytes.length < 9) throw new ProtocolError("message shorter than its fixed header");
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const kind = view.getUint8(0);
  if (!kinds.has(kind)) throw new UnknownKind(view.getUint32(1, true), kind);
  const id = view.getUint32(1, true);
  const length = view.getUint32(5, true);
  if (9 + length > bytes.length) throw new ProtocolError("header runs past the message");
  const parsed: unknown = JSON.parse(new TextDecoder().decode(bytes.subarray(9, 9 + length)));
  return { kind: kind as Kind, id, header: asHeader(parsed), body: bytes.subarray(9 + length) };
}

function asHeader(v: unknown): Header {
  if (typeof v !== "object" || v === null) throw new ProtocolError("header is not an object");
  const o = v as Record<string, unknown>;
  const header: Header = {};
  if (o.scope !== undefined) {
    if (typeof o.scope !== "string") throw new ProtocolError("scope is not a string");
    header.scope = o.scope;
  }
  if (o.heads !== undefined) header.heads = strings(o.heads, "heads");
  if (o.proof !== undefined) header.proof = asProof(o.proof);
  for (const k of ["hash", "item", "in", "after"] as const) {
    const v = o[k];
    if (v === undefined) continue;
    if (typeof v !== "string") throw new ProtocolError(`${k} is not a string`);
    header[k] = v;
  }
  if (o.n !== undefined) {
    if (typeof o.n !== "number" || !Number.isInteger(o.n) || o.n < 0) throw new ProtocolError("n is not a whole number");
    header.n = o.n;
  }
  if (o.v !== undefined) {
    if (typeof o.v !== "number" || !Number.isInteger(o.v) || o.v < 1) throw new ProtocolError("v is not a version");
    header.v = o.v;
  }
  return header;
}

function strings(v: unknown, what: string): string[] {
  if (!Array.isArray(v) || !v.every((x): x is string => typeof x === "string")) throw new ProtocolError(`${what} is not a list of strings`);
  return v;
}

function asProof(v: unknown): Proof {
  if (typeof v !== "object" || v === null) throw new ProtocolError("proof is not an object");
  const o = v as Record<string, unknown>;
  const { key, nonce, sig } = o;
  if (typeof key !== "string" || typeof nonce !== "string" || typeof sig !== "string") throw new ProtocolError("proof is missing key, nonce or sig");
  return { key, nonce, sig, as: strings(o.as, "proof.as"), for: strings(o.for, "proof.for") };
}

/** A signal as the body of a `signal` message. */
export const signalBody = (s: Signal): Uint8Array => new TextEncoder().encode(JSON.stringify(s));

/** The signal a `signal` message carries; its signature is the core's to check. */
export function signalOf(body: Uint8Array): Signal {
  return asSignal(JSON.parse(new TextDecoder().decode(body)));
}

/** The signals a `signals` answer carries. */
export function signalsOf(body: Uint8Array): Signal[] {
  const v: unknown = JSON.parse(new TextDecoder().decode(body));
  if (!Array.isArray(v)) throw new ProtocolError("signals is not a list");
  return v.map(asSignal);
}

function asSignal(v: unknown): Signal {
  if (typeof v !== "object" || v === null) throw new ProtocolError("a signal is not an object");
  const { scope, key, as, at, payload, sig } = v as Record<string, unknown>;
  if (typeof scope !== "string" || typeof key !== "string" || typeof sig !== "string") throw new ProtocolError("a signal is missing scope, key or sig");
  if (as !== null && typeof as !== "string") throw new ProtocolError("a signal's as is not a being or null");
  if (typeof at !== "number" || !Number.isInteger(at) || at < 0) throw new ProtocolError("a signal's at is not a time");
  if (typeof payload !== "object" || payload === null || Array.isArray(payload)) throw new ProtocolError("a signal's payload is not an object");
  return { scope, key, as, at, payload: payload as Signal["payload"], sig };
}
