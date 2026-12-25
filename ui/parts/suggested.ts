/** Whom the viewer may want to follow. The server has no view for it, so it's worked out from the few that say who knows whom. */
import type { Client, Key, Row } from "../../client/index.ts";
import { isPerson } from "./chain.ts";

/** How many of those they follow are asked whom they follow, and how many of theirs are looked at. */
const ASKED = 5;
const EACH = 30;

/** Kept for as long as the page is open, so going about doesn't ask again. */
const known = new WeakMap<Client, Promise<readonly Key[]>>();

/** Those followed by the most of the people the viewer follows; where that gives too few, whoever there is. */
export async function suggested(client: Client, count: number): Promise<readonly Key[]> {
  let all = known.get(client);
  if (all === undefined) known.set(client, (all = find(client, count)));
  return (await all).slice(0, count);
}

async function find(client: Client, count: number): Promise<readonly Key[]> {
  const follows = await client.once("mine", { of: "follow" });
  const mine = new Set(follows.ok ? follows.rows.flatMap((r) => (typeof r.place === "string" ? [r.place] : [])) : []);
  const left = (k: unknown): k is Key => typeof k === "string" && k !== client.person && !mine.has(k);
  const theirs = await Promise.all([...mine].slice(-ASKED).map((person) => client.once("follows", { person, count: EACH })));
  const by = new Map<Key, number>();
  for (const r of theirs) if (r.ok) for (const { person } of r.rows) if (left(person)) by.set(person, (by.get(person) ?? 0) + 1);
  const out = [...by].sort((a, b) => b[1] - a[1]).map(([p]) => p);
  if (out.length >= count) return out;
  const some = await client.once("find", { start: "", count: EACH });
  const more = some.ok ? some.rows.flatMap((r) => (left(r.thing) && !by.has(r.thing) ? [r.thing] : [])) : [];
  if (more.length === 0) return out;
  // Places and tags have handles too.
  const items = await client.once("thing", { things: more });
  return [...out, ...(items.ok ? (items.rows as unknown as Row[]).filter((r) => isPerson(r.item)).map((r) => r.thing) : [])];
}
