/** Finding people by what's typed of their handle or their name. */
import type { Key, Row } from "../../client/index.ts";
import type { App } from "../compose.tsx";
import { called } from "../item.ts";
import { isPerson } from "./chain.ts";

export interface Found {
  id: Key;
  name: string;
  /** With its sign; empty where it was their name that was found, which says no handle. */
  handle: string;
}

/** How many things with the words are looked through for people: the server tells no kind for them. */
const AMONG = 50;

/** At most `count` people whose handle starts with what's typed, then those with the words in their name or on their page. */
export async function findPeople(app: App, typed: string, count: number): Promise<Found[]> {
  const start = typed.trim().toLowerCase().replace(/^@/, "");
  if (start === "") return [];
  const [handles, words] = await Promise.all([
    /^[a-z0-9._]+$/.test(start) ? app.client.once("find", { start, count: count * 2 }) : null,
    app.client.once("search", { words: typed.trim(), count: AMONG }),
  ]);
  const out = new Map<Key, Found>();
  const byHandle = handles?.ok === true ? handles.rows.flatMap((r) => (typeof r.thing === "string" && typeof r.handle === "string" ? [{ id: r.thing, name: typeof r.name === "string" ? r.name : r.handle, handle: `@${r.handle}` }] : [])) : [];
  // A handle can also be a place's or a tag's.
  const items = byHandle.length === 0 ? null : await app.client.once("thing", { things: byHandle.map((f) => f.id) });
  const people = new Set(items?.ok === true ? (items.rows as unknown as Row[]).filter((r) => isPerson(r.item)).map((r) => r.thing) : []);
  for (const f of byHandle) if (people.has(f.id)) out.set(f.id, f);
  if (words.ok) for (const r of words.rows as unknown as Row[]) if (isPerson(r.item) && !out.has(r.thing)) out.set(r.thing, { id: r.thing, name: called(r.item), handle: "" });
  return [...out.values()].slice(0, count);
}
