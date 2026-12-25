/** Giving the server a file: only what it doesn't have yet, and on from where it was when a piece is lost. */
import type { Json, Key } from "./protocol.ts";
import { Sha256 } from "./sha256.ts";

const PIECE = 4 * 1024 * 1024;
/** Up to here a file is read whole for its hash, which is quicker. The browser reads no more than about 2 GB at once. */
const AT_ONCE = 64 * 1024 * 1024;
/** How much is hashed without a pause, for the page to go on being used: some 30 ms on a slow machine. */
const STRETCH = 1024 * 1024;
const TRIES = 5;

const hex = (b: ArrayBuffer): string => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, "0")).join("");

export class NotSent extends Error {
  /** `final`: whether it would be the same another time. */
  constructor(why: string, readonly final = true) {
    super(why);
  }
}

/** `fetch`, to the server and as whoever is signed in. */
export type AskFile = (path: string, init: RequestInit) => Promise<Response>;

const refusal = async (r: Response): Promise<NotSent> => {
  const b = (await r.json().catch(() => null)) as { refused?: { why?: string } } | null;
  return new NotSent(b?.refused?.why ?? `The server answered ${String(r.status)}.`, r.status >= 400 && r.status < 500 && ![401, 408, 429].includes(r.status));
};

async function inPieces(file: Blob): Promise<string> {
  const h = new Sha256();
  for (let at = 0; at < file.size; at += STRETCH) h.add(new Uint8Array(await file.slice(at, at + STRETCH).arrayBuffer()));
  return h.hex();
}

const hashes = new WeakMap<Blob, Promise<string>>();
/** What a file is named by: its bytes. Worked out once for each, so asking early makes it quick later. */
export function hashOf(file: Blob): Promise<string> {
  let hash = hashes.get(file);
  if (hash === undefined) hashes.set(file, (hash = file.size > AT_ONCE ? inPieces(file) : file.arrayBuffer().then((b) => crypto.subtle.digest("SHA-256", b)).then(hex)));
  return hash;
}

/** Tells the server what's coming, and hears how many bytes of it are there already. */
export async function tellOf(f: { hash: string; size: number; type: string }, ask: AskFile, stop?: AbortSignal): Promise<number> {
  const r = await ask("/files", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ hash: f.hash, size: f.size, type: f.type === "" ? "application/octet-stream" : f.type }), signal: stop });
  if (!r.ok) throw await refusal(r);
  return ((await r.json()) as { arrived: number }).arrived;
}

/**
 * Tells the server of a file, which is when a thing can be made of it (`add_media`), and gives what
 * sends its bytes, after the `arrived` that are there already.
 */
export async function declare(file: Blob, ask: AskFile, stop?: AbortSignal, known?: string): Promise<{ hash: string; arrived: number; send: (progress: (sent: number, total: number) => void) => Promise<void> }> {
  const hash = known ?? (await hashOf(file));
  const post = () => tellOf({ hash, size: file.size, type: file.type }, ask, stop);
  let at = await post();
  return {
    hash,
    arrived: at,
    async send(progress) {
      let failed = 0;
      progress(at, file.size);
      while (at < file.size) {
        try {
          const r = await ask(`/files/${hash}`, { method: "PATCH", headers: { "upload-offset": String(at), "content-type": "application/offset+octet-stream" }, body: file.slice(at, at + PIECE), signal: stop });
          const next = Number(r.headers.get("upload-offset") ?? NaN);
          if (!r.ok && r.status !== 409) throw await refusal(r);
          // Another page is sending it, or the last piece is still being taken.
          if (!r.headers.has("upload-offset") || !Number.isFinite(next)) throw new NotSent("The server didn't say how much has arrived.", false);
          at = next;
          failed = 0;
          progress(at, file.size);
        } catch (e) {
          if ((e instanceof NotSent && e.final) || stop?.aborted === true || ++failed >= TRIES) throw e;
          await new Promise((yes) => { setTimeout(yes, 500 * 2 ** failed); });
          at = await post().catch(() => at);
        }
      }
    },
  };
}

/** Addresses, in this page, of the bytes of things that are here because they're being sent. */
const here = new Map<Key, string>();
/** Has a thing shown from these bytes, or from the server again. */
export function showFromHere(thing: Key, bytes: Blob | null): void {
  const was = here.get(thing);
  if (was !== undefined) URL.revokeObjectURL(was);
  if (bytes === null) here.delete(thing);
  else here.set(thing, URL.createObjectURL(bytes));
}
/** Where the bytes of a thing that has some are, for whoever may see it. */
export const mediaPath = (thing: Key): string => here.get(thing) ?? `/media/${thing}`;

/** What `add_media` is told of a file. */
export const mediaArgs = (hash: string, key: Key, more: { name?: string; alt?: string; width?: number; height?: number; seconds?: number; waveform?: number[]; poster?: Key }): Record<string, Json> => ({ file: hash, key, ...more });
