import type { Key, Row } from "../../client/index.ts";
import { module } from "../compose.tsx";
import { called, kindOf } from "../item.ts";
import { searchPanel, searchPanelOptions, type PanelHit } from "../modules/search-panel.tsx";
import { nameOf, whoIn } from "../parts/names.ts";
import { channelsHere, itemOf, myTalks } from "../parts/places.ts";
import { threadsUnder } from "../parts/threads.ts";

type Where = Pick<NonNullable<PanelHit["where"]>, "name" | "kind">;

export default module({
  decode: searchPanelOptions.decode,
  about: { label: "Search results", description: "What the message search found, each with where it was said and a way to it.", places: "layout", fields: searchPanelOptions.fields },
  make: (o, app, of) => {
    const channels = channelsHere(app, of);
    const under = threadsUnder(app, of);
    const talks = myTalks(app, of);
    const item = itemOf(app, of);
    /** The places searched: the space's channels and their threads, only those asked for if some were, or the viewer's conversations. */
    const places = (only: readonly Key[] | null): ReadonlyMap<Key, Where> => {
      if (app.space.item?.is?.community === undefined) return new Map(talks().map((t) => [t.place, { name: nameOf(app)({ thing: t.place, pos: 0, item: item(t.place) }), kind: "place.chat" }]));
      return new Map(channels.rows().filter((c) => only === null || only.includes(c.thing)).flatMap((c) => [
        [c.thing, { name: called(c.item), kind: kindOf(c.item) }] as const,
        ...under(c.thing).map((t) => [t.thing, { name: t.name ?? "", kind: "place.thread" }] as const),
      ]));
    };
    const whereOf = async (thing: Key, searched: ReadonlyMap<Key, Where>): Promise<PanelHit["where"]> => {
      const r = await app.client.once("backlinks", { thing });
      const place = r.ok ? r.rows.find((x) => x.how === "in" && typeof x.thing === "string" && searched.has(x.thing))?.thing : undefined;
      if (typeof place !== "string") return null;
      const found = searched.get(place);
      return found === undefined ? null : { ...found, url: app.links.at(app.space.thing, place, thing) };
    };
    return searchPanel(o, {
      search: async (q) => {
        const searched = places(q.in);
        if (searched.size === 0) return { hits: [], next: null };
        const r = await app.client.once("search_in", { words: q.text, places: [...searched.keys()], count: q.n, ...(q.by === null ? {} : { by: q.by }), ...(q.cursor === undefined ? {} : { before: q.cursor }) });
        if (!r.ok) throw new Error(r.why);
        const rows = r.rows as unknown as Row[];
        const messages = rows.filter((row) => kindOf(row.item) === "message");
        return { hits: await Promise.all(messages.map(async (row) => ({ row, where: await whereOf(row.thing, searched) }))), next: rows.length < q.n ? null : (rows.at(-1)?.thing ?? null) };
      },
      query: app.query,
      who: whoIn(app),
    });
  },
});
