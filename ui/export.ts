/**
 * An archive of what somebody made and what's theirs: everything as the server gives it to them, as
 * JSON, and the files they sent, in a zip (stored, not compressed: most of it is pictures, which are
 * compressed already), with a readme of what's where.
 */
import type { Item, Json, Key } from "../client/index.ts";
import { zip } from "../src/export.ts";

/** A thing they made, as `made` has it. */
export interface Made {
  thing: Key;
  item: Item;
  places?: Json;
  refers?: Json;
}

export interface ExportSource {
  me: () => { id: Key; name: string };
  /** What they made after a thing, oldest first; empty when that's all. Rejects with a reason. */
  made: (after: Key | null) => Promise<readonly Made[]>;
  /** Their rows of one kind: their settings, their follows. */
  mine: (of: string) => Promise<readonly Readonly<Record<string, Json>>[]>;
  /** A file's bytes; null where the server has none. */
  file: (thing: Key) => Promise<Uint8Array | null>;
}

export interface Archive {
  bytes: Uint8Array<ArrayBuffer>;
  things: number;
  attached: number;
}

/** Every kind of `mine`. */
const MINE = ["setting", "mute", "hears", "seen", "follow", "approved", "approved_me", "refuses", "member", "invited", "asked", "known_as", "known_detail", "ignored", "later", "part_mine", "amount"];

const EXTENSIONS: Readonly<Record<string, string>> = { "image/svg+xml": ".svg", "image/png": ".png", "image/jpeg": ".jpg", "image/gif": ".gif", "image/webp": ".webp", "video/mp4": ".mp4", "video/webm": ".webm", "audio/mpeg": ".mp3", "audio/webm": ".weba", "application/pdf": ".pdf", "text/plain": ".txt" };

/** Where a file goes in the archive: by its thing, so two of one name don't meet, under the name it was sent with. */
export function pathOf(m: Made): string {
  const { name = "" } = m.item.is?.named ?? {};
  const type = m.item.is?.media?.type;
  const safe = (typeof name === "string" ? name : "").replace(/[^\p{L}\p{N}._ -]/gu, "_").slice(0, 80);
  return `files/${m.thing}/${safe === "" || /^\.+$/.test(safe) ? `file${EXTENSIONS[typeof type === "string" ? type : ""] ?? ""}` : safe}`;
}

const readme = (me: { id: Key; name: string }, things: number, attached: number): string => `# Data of ${me.name}

What ${me.name} (${me.id}) made and set here, as the server held it on ${new Date().toISOString()}.

- \`data/things.json\`: the ${String(things)} things they made, oldest first: messages, places, pages, files. Each has its key (\`thing\`), what it is and says (\`item\`), the places it's in (\`places\`) and what it refers to (\`refers\`). Those they made that have a file have where it is here (\`file\`).
- \`data/mine/\`: what else is theirs, a file for each kind: settings, follows, friends, memberships, how they're known in a place.
- \`files/\`: the ${String(attached)} files they sent, by the key of the thing each is.
`;

export async function gather(from: ExportSource, progress: (looked: number) => void): Promise<Archive> {
  const encode = (text: string) => new TextEncoder().encode(text);
  const json = (v: unknown) => encode(`${JSON.stringify(v, null, 2)}\n`);
  const things: (Made & { file?: string })[] = [];
  for (let after: Key | null = null; ; ) {
    const next = await from.made(after);
    const last = next.at(-1);
    if (last === undefined) break;
    things.push(...next);
    after = last.thing;
    progress(things.length);
  }
  const files: { path: string; bytes: Uint8Array }[] = [];
  for (const m of things) {
    if (m.item.is?.media === undefined) continue;
    const bytes = await from.file(m.thing);
    if (bytes === null) continue;
    m.file = pathOf(m);
    files.push({ path: m.file, bytes });
  }
  const mine = await Promise.all(MINE.map(async (of) => ({ path: `data/mine/${of}.json`, rows: await from.mine(of) })));
  const attached = files.length;
  const me = from.me();
  const all = [
    { path: "README.md", bytes: encode(readme(me, things.length, attached)) },
    { path: "data/things.json", bytes: json(things) },
    ...mine.filter((m) => m.rows.length > 0).map((m) => ({ path: m.path, bytes: json(m.rows) })),
    ...files,
  ];
  return { bytes: zip(all), things: things.length, attached };
}
