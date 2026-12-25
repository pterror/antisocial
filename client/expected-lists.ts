/** What putting things in places and on lists is expected to do: reposting, saving, keeping lists of people. */
import { count, key, str, yes, type Around, type Expect } from "./expected.ts";
import type { Key, Mark } from "./protocol.ts";
import { marked, type Expected, type Fields } from "./view.ts";

/** The viewer's own mark that they put a thing there. On their own page that's a repost, which is counted. */
const kept = (a: Around, thing: Key, place: Key, on: boolean): Expected => ({
  thing,
  alter: (item) => {
    const here = (m: Mark) => m.place === place;
    if ((item.mine?.some((m) => m.what === "kept" && here(m)) === true) === on) return item;
    const next = marked(item, "kept", here, on ? { what: "kept", place, at: new Date(a.at).toISOString() } : null);
    return place === a.me ? count(next, "repost", on ? 1 : -1) : next;
  },
});

/** A list as `lists` has it, having or not having the thing asked about. */
const listed = (list: Key, thing: Key, on: boolean): Expected => ({
  view: "lists",
  edit: (rows, args) => {
    const r = rows.get(list);
    if (r === undefined || args.thing !== thing || r.has === on) return;
    rows.set(list, { ...r, has: on, things: Math.max(0, Number(r.things ?? 0) + (on ? 1 : -1)) });
  },
});

export const EXPECTED_LISTS: Record<string, Expect> = {
  put: (args, a) => {
    const [thing, place] = [key(args.thing), key(args.place)];
    const item = a.item(thing);
    return [
      ...(item === undefined ? [] : [{ in: place, thing, pos: Math.max(a.at * 1000, a.newest(place)) + a.nth, rank: str(args.rank), actor: a.me, shares: args.shares !== false, quiet: args.quiet === true, ...(str(args.until) === null ? {} : { until: str(args.until) }), item }]),
      kept(a, thing, place, true),
      listed(place, thing, true),
    ];
  },
  take_out: (args, a) => [{ out: key(args.place), thing: key(args.thing) }, kept(a, key(args.thing), key(args.place), false), listed(key(args.place), key(args.thing), false)],
  create_list: (args, a) => [{
    view: "lists",
    where: (v) => v.person === a.me,
    edit: (rows) => {
      const id = key(args.key);
      if (rows.get(id) !== undefined) return;
      const row: Fields = { list: id, name: key(args.name), about: str(args.about), style: str(args.style), since: new Date(a.at).toISOString(), open: yes({ yes: args.open ?? true }), things: 0, has: false };
      rows.set(id, row);
    },
  }],
};
