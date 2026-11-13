/**
 * The relay protocol between a device and a relay. One binary message per WebSocket frame:
 *
 *   u8 kind | u32 request id | u32 header length | header (UTF-8 JSON) | body (framed wire-form ops)
 *
 * Ops always travel in the core's wire form and are never decoded on the way. The header carries only
 * what the core asks for alongside them (a scope, a read proof, heads), all strings.
 */
import type { Proof } from "./core.ts";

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
} as const;
export type Kind = (typeof Kind)[keyof typeof Kind];

export interface Header {
  scope?: string;
  proof?: Proof;
  heads?: string[];
  /** How many items, for `items`. */
  n?: number;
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

export function decode(bytes: Uint8Array): Message {
  if (bytes.length < 9) throw new ProtocolError("message shorter than its fixed header");
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const kind = view.getUint8(0);
  if (!kinds.has(kind)) throw new ProtocolError(`unknown message kind ${String(kind)}`);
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
  for (const k of ["hash", "item", "in"] as const) {
    const v = o[k];
    if (v === undefined) continue;
    if (typeof v !== "string") throw new ProtocolError(`${k} is not a string`);
    header[k] = v;
  }
  if (o.n !== undefined) {
    if (typeof o.n !== "number" || !Number.isInteger(o.n) || o.n < 0) throw new ProtocolError("n is not a whole number");
    header.n = o.n;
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
