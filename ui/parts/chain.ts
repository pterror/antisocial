/** What a thing is in, and what that is in, up to a place that's in nothing: for things that come without their place. */
import type { Client, Item, Key, Row } from "../../client/index.ts";

/** A message, in a thread, about a message, in a channel, in a community. */
const DEEP = 6;

/** Somebody's page: what's in no place and nobody made. */
export const isPerson = (i: Item | undefined): boolean => i !== undefined && i.author == null && i.is?.named !== undefined && i.is.community === undefined;

const known = new WeakMap<Client, Map<Key, Promise<readonly Row[]>>>();

/** The thing and each place it's in, nearest first, as far as the viewer may see. Asked once for each thing. */
export function chainOf(client: Client, thing: Key): Promise<readonly Row[]> {
  let of = known.get(client);
  if (of === undefined) known.set(client, (of = new Map<Key, Promise<readonly Row[]>>()));
  let chain = of.get(thing);
  if (chain === undefined) of.set(thing, (chain = find(client, thing)));
  return chain;
}

async function find(client: Client, thing: Key): Promise<readonly Row[]> {
  const items = async (things: Key[]): Promise<Row[]> => {
    if (things.length === 0) return [];
    const r = await client.once("thing", { things });
    return r.ok ? (r.rows as unknown as Row[]).filter((x) => x.item != null) : [];
  };
  let [at] = await items([thing]);
  const out: Row[] = [];
  while (at !== undefined && out.length < DEEP) {
    out.push(at);
    const row: Row = at;
    if (isPerson(row.item)) break;
    const r = await client.once("backlinks", { thing: row.thing });
    const places = r.ok ? r.rows.flatMap((x) => (x.how === "in" && typeof x.thing === "string" ? [x.thing] : [])) : [];
    // It can also be on the pages of those who passed it on, and on lists of the viewer's.
    const author = row.item?.author ?? null;
    const found = await items(author !== null && places.includes(author) ? [author] : places);
    at = found.find((p) => !isPerson(p.item) && p.item?.is?.list === undefined) ?? found.find((p) => isPerson(p.item));
  }
  return out;
}

/** Whether something is a post on somebody's page, or in answer to one, rather than said in a place people share. */
export const onPage = (chain: readonly Row[]): boolean => chain.length > 1 && isPerson(chain.at(-1)?.item);
