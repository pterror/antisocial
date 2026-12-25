/** Giving the server a file: only what it doesn't have yet, and on from where it was when a piece is lost. */
import type { Json, Key } from "./protocol.ts";

const PIECE = 4 * 1024 * 1024;
const TRIES = 5;

const hex = (b: ArrayBuffer): string => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, "0")).join("");

export class NotSent extends Error {}

const refusal = async (r: Response): Promise<NotSent> => {
  const b = (await r.json().catch(() => null)) as { refused?: { why?: string } } | null;
  return new NotSent(b?.refused?.why ?? `The server answered ${String(r.status)}.`);
};

/** What a file is named by: its bytes. */
export const hashOf = async (file: Blob): Promise<string> => hex(await crypto.subtle.digest("SHA-256", await file.arrayBuffer()));

/**
 * Tells the server of a file, which is when a thing can be made of it (`add_media`), and gives what
 * sends its bytes. `ask` is `fetch`, to the server and as whoever is signed in.
 */
export async function declare(file: Blob, ask: (path: string, init: RequestInit) => Promise<Response>, stop?: AbortSignal): Promise<{ hash: string; send: (progress: (sent: number, total: number) => void) => Promise<void> }> {
  const hash = await hashOf(file);
  const post = async () => {
    const r = await ask("/files", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ hash, size: file.size, type: file.type === "" ? "application/octet-stream" : file.type }), signal: stop });
    if (!r.ok) throw await refusal(r);
    return ((await r.json()) as { arrived: number }).arrived;
  };
  let at = await post();
  return {
    hash,
    async send(progress) {
      let failed = 0;
      progress(at, file.size);
      while (at < file.size) {
        try {
          const r = await ask(`/files/${hash}`, { method: "PATCH", headers: { "upload-offset": String(at), "content-type": "application/offset+octet-stream" }, body: file.slice(at, at + PIECE), signal: stop });
          const next = Number(r.headers.get("upload-offset") ?? NaN);
          if (!r.ok && r.status !== 409) throw await refusal(r);
          if (!Number.isFinite(next)) throw new NotSent("The server didn't say how much has arrived.");
          at = next;
          failed = 0;
          progress(at, file.size);
        } catch (e) {
          if (e instanceof NotSent || stop?.aborted === true || ++failed >= TRIES) throw e;
          await new Promise((yes) => { setTimeout(yes, 500 * 2 ** failed); });
          at = await post().catch(() => at);
        }
      }
    },
  };
}

/** Where the bytes of a thing that has some are, for whoever may see it. */
export const mediaPath = (thing: Key): string => `/media/${thing}`;

/** What `add_media` is told of a file. */
export const mediaArgs = (hash: string, key: Key, more: { name?: string; alt?: string; width?: number; height?: number; seconds?: number; waveform?: number[]; poster?: Key }): Record<string, Json> => ({ file: hash, key, ...more });
