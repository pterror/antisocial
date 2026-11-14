/**
 * "Download your data": an archive of what a being made, read through the same HTTP API any program
 * uses, as that being. It holds only what the reader may read, since every read is the node's
 * answer to that being; nothing here has a path of its own into the node.
 *
 * What it gathers: the being itself and the profiles it presents, every thing it made that it can
 * still read where it reads (posts, messages, replies, reactions and votes, follow lists, pages,
 * places it made, its prefs), each with its props and relations, and the bytes attached to them.
 * It is found by walking from the being's own places and the places the node holds that the being
 * reads, through what each contains.
 *
 * The archive is a zip (stored, not compressed: most of the bytes are pictures already compressed)
 * of JSON beside the files, with a readme of its layout, as Discord's and X's data packages are.
 * Its pages are also notes in a markdown folder, as Notion's export is, written by the
 * markdown-folder adapter; a block's props are its type, text and state as the reader reads them.
 */
import type { Json } from "./actions.ts";
import { folderOf } from "./adapters/markdown-vault.ts";
import { blockOf, blockProps } from "./blocks.ts";
import { UI_API } from "./ui-api.ts";
import type { Projection, Thing } from "./views.ts";

export interface ExportApi {
  things: (ids: readonly string[], depth: number) => Promise<Thing[]>;
  items: (scope: string) => Promise<Thing[]>;
  held: (kind: string) => Promise<Thing[]>;
  /** The bytes attached to `scope` as `prop`; null where none can be read. */
  blob: (scope: string, prop: string) => Promise<Uint8Array | null>;
}

/** The API over HTTP, as `as` on `device`: same-origin with the page's cookie (`base` ""), or a program's bearer token. */
export function httpExportApi(base: string, session: { device: string; as: string }, token: string | null = null): ExportApi {
  const headers: Record<string, string> = token === null ? {} : { authorization: `Bearer ${token}` };
  const q = (extra: Record<string, string>) => new URLSearchParams({ device: session.device, as: session.as, api: String(UI_API.speaks), ...extra }).toString();
  const get = async <T>(path: string, extra: Record<string, string>): Promise<T> => {
    const r = await fetch(`${base}/api/${path}?${q(extra)}`, { headers });
    if (!r.ok) throw new ExportError(`the node answered ${String(r.status)} to ${path}`);
    return (await r.json()) as T;
  };
  return {
    things: (ids, depth) => get<Thing[]>("things", { ids: ids.join(","), depth: String(depth) }),
    items: async (scope) => (await get<Projection>("project", { fn: "items", scope, depth: "0" })).things,
    held: async (kind) => (await get<Projection>("project", { fn: "held", kind, depth: "0" })).things,
    blob: async (scope, prop) => {
      const r = await fetch(`${base}/api/blob?${q({ scope, prop })}`, { headers });
      return r.ok ? new Uint8Array(await r.arrayBuffer()) : null;
    },
  };
}

export class ExportError extends Error {}

export interface ExportOptions {
  /** Kinds of place the walk starts from besides the being's own: the places it may be in. */
  places: readonly string[];
  /** Most things looked at; past it the archive says it stopped. */
  most: number;
  /** Told how many things have been looked at so far. */
  progress?: (looked: number) => void;
}

export const EXPORT_PLACES = ["place.server", "place.channel", "place.chat", "community", "posts", "follows", "stories", "gallery", "vault", "journal", "database", "followers", "lists"] as const;

export interface Archive {
  files: { path: string; bytes: Uint8Array }[];
  things: number;
  attached: number;
  /** Whether the walk stopped at `most` before it had looked at everything. */
  stopped: boolean;
}

interface Entry {
  id: string;
  kind: string;
  /** When it was made, as its genesis claims (ms since the epoch). */
  made: number;
  /** The place it was found in, if any. */
  in: string | null;
  props: Record<string, Json>;
  relations: { rel: string; to: string; at?: number }[];
  /** Files attached to it, by prop: the path in this archive. */
  files: Record<string, string>;
}

const BATCH = 100;

const isBlob = (v: Json | undefined): v is { blob: string; type: string } => typeof v === "object" && v !== null && !Array.isArray(v) && typeof v.blob === "string" && typeof v.type === "string";

const EXTENSIONS: Record<string, string> = { "image/svg+xml": ".svg", "image/png": ".png", "image/jpeg": ".jpg", "image/gif": ".gif", "image/webp": ".webp", "video/mp4": ".mp4", "video/webm": ".webm", "audio/mpeg": ".mp3", "application/pdf": ".pdf", "text/plain": ".txt" };

/** A file name of the prop's own, or its attachment's name. */
function fileName(t: Thing, prop: string, type: string): string {
  const declared = t.typed?.kind === "message" ? t.typed.attachments.find((a) => a.prop === prop)?.name : undefined;
  const safe = (s: string) => s.replace(/[^\p{L}\p{N}._ -]/gu, "_").slice(0, 80);
  return declared !== undefined && declared !== "" ? `${safe(prop)}-${safe(declared)}` : `${safe(prop)}${EXTENSIONS[type] ?? ""}`;
}

export async function gather(api: ExportApi, being: string, o: ExportOptions): Promise<Archive> {
  const seen = new Set<string>();
  const where = new Map<string, string | null>();
  const mine: Thing[] = [];
  /** What each thing looked at holds, in its order. */
  const inOrder = new Map<string, string[]>();
  const looked = new Map<string, Thing>();
  let stopped = false;
  let frontier: { id: string; in: string | null }[] = [{ id: being, in: null }];
  const add = (id: string, place: string | null, next: { id: string; in: string | null }[]) => {
    if (seen.has(id)) return;
    seen.add(id);
    where.set(id, place);
    next.push({ id, in: place });
  };
  seen.add(being);
  where.set(being, null);
  const starts: { id: string; in: string | null }[] = [];
  for (const kind of o.places) for (const t of await api.held(kind)) if (t.held) add(t.id, null, starts);
  frontier = [...frontier, ...starts];
  while (frontier.length > 0) {
    if (seen.size > o.most) {
      stopped = true;
      break;
    }
    const next: { id: string; in: string | null }[] = [];
    for (let i = 0; i < frontier.length; i += BATCH) {
      const batch = frontier.slice(i, i + BATCH);
      const viewed = await api.things(batch.map((b) => b.id), 2);
      for (const t of viewed) {
        if (!t.held) continue;
        looked.set(t.id, t);
        if (t.owner?.id === being || t.id === being) mine.push(t);
        if (t.typed?.kind === "being") for (const p of ["posts", "follows", "stories", "gallery", "notes", "prefs"] as const) {
          const own = t.typed[p];
          if (t.id === being && own !== null) add(own, null, next);
        }
        const lists = t.props?.lists;
        if (t.id === being && typeof lists === "string") add(lists, null, next);
        for (const r of t.relations ?? []) if (t.id === being && r.rel === "presents") add(r.to.id, null, next);
        const inside = t.more === true ? await api.items(t.id) : (t.contains ?? []);
        inOrder.set(t.id, inside.map((c) => c.id));
        for (const c of inside) add(c.id, t.id, next);
      }
      o.progress?.(seen.size);
    }
    frontier = next;
  }

  const files: Archive["files"] = [];
  const entries: Entry[] = [];
  let attached = 0;
  for (const t of mine) {
    const props: Record<string, Json> = t.kind === "block" ? { ...(t.props ?? {}), ...blockProps(blockOf(t.props)) } : { ...(t.props ?? {}) };
    const own: Record<string, string> = {};
    for (const [prop, v] of Object.entries(props)) {
      if (!isBlob(v)) continue;
      const bytes = await api.blob(t.id, prop);
      if (bytes === null) continue;
      const path = `files/${t.id}/${fileName(t, prop, v.type)}`;
      files.push({ path, bytes });
      own[prop] = path;
      attached++;
    }
    entries.push({ id: t.id, kind: t.kind ?? "", made: t.at ?? 0, in: where.get(t.id) ?? null, props, relations: (t.relations ?? []).map((r) => ({ rel: r.rel, to: r.to.id, ...(r.at === undefined ? {} : { at: r.at }) })), files: own });
  }
  entries.sort((a, b) => a.made - b.made);
  const self = mine.find((t) => t.id === being);
  const places = [...new Set(entries.map((e) => e.in).filter((p): p is string => p !== null))];
  const placeNames = (await namesOf(api, places)).map((p) => ({ id: p.id, kind: p.kind ?? "", name: p.name ?? "" }));
  const text = (v: unknown) => new TextEncoder().encode(`${JSON.stringify(v, null, 2)}\n`);
  const pages = mine.filter((t) => t.kind === "page").map((t) => ({
    title: t.typed?.kind === "page" ? t.typed.title : (t.name ?? "Untitled"),
    blocks: (inOrder.get(t.id) ?? []).flatMap((id) => {
      const b = looked.get(id);
      return b?.kind === "block" && b.owner?.id === being ? [blockOf(b.props)] : [];
    }),
  }));
  const notes = Object.entries(folderOf(pages)).map(([path, md]) => ({ path: `notes/${path}`, bytes: new TextEncoder().encode(md) }));
  files.unshift(
    { path: "README.md", bytes: new TextEncoder().encode(readme(self?.name ?? being, being, entries.length, attached, stopped)) },
    { path: "data/being.json", bytes: text({ id: being, name: self?.name ?? "", profile: self?.profile ?? null, exported: new Date().toISOString() }) },
    { path: "data/things.json", bytes: text(entries) },
    { path: "data/places.json", bytes: text(placeNames) },
    ...notes,
  );
  return { files, things: entries.length, attached, stopped };
}

async function namesOf(api: ExportApi, ids: string[]): Promise<Thing[]> {
  const out: Thing[] = [];
  for (let i = 0; i < ids.length; i += BATCH) out.push(...(await api.things(ids.slice(i, i + BATCH), 0)));
  return out;
}

function readme(name: string, being: string, things: number, attached: number, stopped: boolean): string {
  return `# Your data: ${name}

Everything ${name} (\`${being}\`) made that this node holds and lets ${name} read, as of ${new Date().toISOString()}: ${String(things)} things and ${String(attached)} attached files.${stopped ? " The node stopped looking before it had seen everything; ask again for the rest." : ""}

## Layout

- \`data/being.json\`: the being, and the profile it is shown by.
- \`data/things.json\`: every thing it made, oldest first. Each has its \`id\`, \`kind\` (\`message\` for posts, messages, replies and comments; \`mark\` for a reaction, a like or a vote; \`profile\`; \`follows\`, \`posts\` and the other places it made; \`prefs\` for its settings), \`made\` (when, in ms since 1970), \`in\` (the place it was found in, listed in \`places.json\`), its \`props\` as the node holds them, its \`relations\` (\`follows\`, \`presents\`, \`pins\`, \`reposts\` and the like, each to a thing's id), and \`files\`, the path of each attached file in this archive by the prop it is attached as.
- \`data/places.json\`: the places those things are in: id, kind and name.
- \`files/<thing id>/\`: the bytes attached to each thing, under the prop's or the file's own name.
- \`notes/\`: each page it made as a markdown note named by its title, its blocks in order (headings, lists, to-dos, quotes, code and dividers as markdown writes them).

## Not in it

- What it made that this node doesn't hold (on a device that never sent it here), or that it can no longer read.
- Sealed things this node can't open.
- What others made, even where it is about this being (replies to its posts, reactions to them): those are theirs.
- History: each thing as it is now, not each change to it. The node keeps the signed history; nothing exports it yet.

Deleting any of this isn't possible here yet: erasure belongs to the network's core.
`;
}

// --- A stored zip ------------------------------------------------------------------------------

const CRC = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (const b of bytes) c = (CRC[(c ^ b) & 0xff] ?? 0) ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/** A zip of the files, stored without compression, names in UTF-8 (APPNOTE 6.3.9, flag bit 11). */
export function zip(files: readonly { path: string; bytes: Uint8Array }[], at = new Date()): Uint8Array<ArrayBuffer> {
  const time = ((at.getHours() << 11) | (at.getMinutes() << 5) | (at.getSeconds() >> 1)) & 0xffff;
  const date = (((at.getFullYear() - 1980) << 9) | ((at.getMonth() + 1) << 5) | at.getDate()) & 0xffff;
  const parts: Uint8Array[] = [];
  const central: Uint8Array[] = [];
  let offset = 0;
  for (const f of files) {
    const name = new TextEncoder().encode(f.path);
    const crc = crc32(f.bytes);
    const local = new DataView(new ArrayBuffer(30));
    local.setUint32(0, 0x04034b50, true);
    local.setUint16(4, 20, true);
    local.setUint16(6, 0x0800, true);
    local.setUint16(8, 0, true);
    local.setUint16(10, time, true);
    local.setUint16(12, date, true);
    local.setUint32(14, crc, true);
    local.setUint32(18, f.bytes.length, true);
    local.setUint32(22, f.bytes.length, true);
    local.setUint16(26, name.length, true);
    local.setUint16(28, 0, true);
    parts.push(new Uint8Array(local.buffer), name, f.bytes);
    const c = new DataView(new ArrayBuffer(46));
    c.setUint32(0, 0x02014b50, true);
    c.setUint16(4, 20, true);
    c.setUint16(6, 20, true);
    c.setUint16(8, 0x0800, true);
    c.setUint16(10, 0, true);
    c.setUint16(12, time, true);
    c.setUint16(14, date, true);
    c.setUint32(16, crc, true);
    c.setUint32(20, f.bytes.length, true);
    c.setUint32(24, f.bytes.length, true);
    c.setUint16(28, name.length, true);
    c.setUint32(42, offset, true);
    central.push(new Uint8Array(c.buffer), name);
    offset += 30 + name.length + f.bytes.length;
  }
  const size = central.reduce((n, p) => n + p.length, 0);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true);
  end.setUint16(8, files.length, true);
  end.setUint16(10, files.length, true);
  end.setUint32(12, size, true);
  end.setUint32(16, offset, true);
  const all = [...parts, ...central, new Uint8Array(end.buffer)];
  const out = new Uint8Array(all.reduce((n, p) => n + p.length, 0));
  let at2 = 0;
  for (const p of all) {
    out.set(p, at2);
    at2 += p.length;
  }
  return out;
}

/** The files of a zip `zip` made: stored entries only. */
export function unzip(bytes: Uint8Array): { path: string; bytes: Uint8Array }[] {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const out: { path: string; bytes: Uint8Array }[] = [];
  let at = 0;
  while (at + 30 <= bytes.length && view.getUint32(at, true) === 0x04034b50) {
    const size = view.getUint32(at + 18, true);
    const nameLength = view.getUint16(at + 26, true);
    const extra = view.getUint16(at + 28, true);
    const start = at + 30 + nameLength + extra;
    out.push({ path: new TextDecoder().decode(bytes.subarray(at + 30, at + 30 + nameLength)), bytes: bytes.slice(start, start + size) });
    at = start + size;
  }
  return out;
}
