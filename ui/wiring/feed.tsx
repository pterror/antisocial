import { createMemo } from "solid-js";
import { placeLine, type Key, type Row } from "../../client/index.ts";
import { speak } from "../../public/live.ts";
import { module } from "../compose.tsx";
import { called, isThread, words } from "../item.ts";
import { createThing, createTimeline, type PlaceList } from "../live.ts";
import { feed, feedCommands, feedOptions } from "../modules/feed.tsx";
import { FIRST } from "../parts/feeds.ts";
import { whoIn } from "../parts/names.ts";
import type { Reading } from "../parts/unread.ts";

declare module "../compose.tsx" {
  interface Loans {
    /** Where a feed's items can come from, by the name its options say: what's followed, a list's people. Opened when a feed asks for it. */
    source: { name: string; open: () => { list: PlaceList; of: () => Key | null } };
    /** Puts what a feed shows in another order, or leaves some out, while its choice is made; null while it isn't. */
    arrange: () => ((rows: readonly Row[]) => readonly Row[]) | null;
    /** Which of a feed's items are shown while a choice is made, the others left out; null while it isn't. */
    among: () => ((row: Row) => boolean) | null;
    /** What's read, for whoever moves it on. */
    reading: Reading;
  }
}

/** What arrives quietly is where it is for others to find: channels, roles, pictures of emoji. A thread started in it is part of what went on. */
const said = (r: Row) => r.quiet !== true || isThread(r.item);
const threads = (r: Row) => isThread(r.item);

/** A list with only some of its rows. */
const only = (list: PlaceList, keep: (r: Row) => boolean): PlaceList => {
  const ids = createMemo(() => list.ids().filter((id) => { const r = list.row(id); return r !== undefined && keep(r); }));
  return { ...list, ids, rows: createMemo(() => ids().flatMap((id) => list.row(id) ?? [])) };
};

export default module({
  decode: feedOptions.decode,
  about: { label: "Items", description: "What the place shown holds, or what's followed, as a list.", places: "layout", fields: feedOptions.fields },
  commands: feedCommands,
  make: (o, app, of) => {
    const place = () => app.shown?.thing ?? null;
    const source = of.lent("source", app).find((s) => s.name === o.source)?.open() ?? { list: createTimeline(app.client, () => { const p = place(); return p === null ? null : placeLine(p); }, FIRST), of: place };
    const arrange = of.lent("arrange", app);
    const among = of.lent("among", app);
    const shown = o.shows === "threads" ? threads : said;
    const read = of.lent("reading", app)[0];
    const reacting = of.lent("reacting", app)[0];
    const [like] = reacting?.values ?? [];
    return feed(o, {
      list: only(source.list, (r) => shown(r) && among.every((a) => a()?.(r) !== false)),
      of: source.of,
      arrange: () => {
        const now = arrange.map((a) => a()).filter((a) => a !== null);
        return now.length === 0 ? null : (rows) => now.reduce((r, a) => a(r), rows);
      },
      thing: (id) => createThing(app.client, () => id),
      provide: app.provide,
      go: app.go,
      me: app.me,
      focus: () => app.focus,
      at: () => app.at,
      like: reacting === undefined ? null : (row) => { if (!reacting.has(row, like ?? "1")) reacting.toggle(row, like ?? "1"); },
      linkTo: (id) => app.links.focus(id),
      up: () => app.links.up(),
      drawItem: app.drawItem,
      motion: app.motion,
      reading: read === undefined ? null : { reached: read.reached, first: () => { const u = read.opened(); return u === null ? undefined : u.n === 0 ? null : u.first; } },
      say: (row) => { speak(`${whoIn(app)(row.item?.author ?? "").name}: ${words(row.item) || called(row.item) || "sent something"}`); },
    });
  },
});
