import { createMemo } from "solid-js";
import { NOBODY, newKey } from "../../client/index.ts";
import { module, type App } from "../compose.tsx";
import { called, words } from "../item.ts";
import { createTimeline, createView } from "../live.ts";
import { lists, listsOptions } from "../modules/lists.tsx";
import { FIRST } from "../parts/feeds.ts";
import { createLists, PEOPLE, type List } from "../parts/lists.ts";
import { opener, openFor } from "../parts/surfaces.ts";

const PICK = "lists";
/** The list the page shows, if it shows one. */
const shownList = (app: App) => (app.space.item?.is?.list === undefined ? null : app.space.thing);

export default module({
  decode: listsOptions.decode,
  about: { label: "Lists", description: "Lists of people the viewer keeps, each a feed of what those on it post.", places: "layout", fields: listsOptions.fields },
  lends: {
    source: (_o, app) => ({ name: "list", open: () => ({ list: createTimeline(app.client, () => { const list = shownList(app); return list === null ? null : { view: "feed_of", args: { list } }; }, FIRST), of: () => shownList(app) }) }),
    personActions: (o, app) => (who) => (o.part !== "dialog" || app.me === NOBODY || who === app.me ? [] : [{ label: o.entry.replaceAll("{name}", app.people.who(who).name), run: () => { opener(app, PICK)(who); return Promise.resolve({ ok: true as const }); } }]),
  },
  make: (o, app) => {
    const adding = () => (o.part === "dialog" ? (openFor(app, PICK)?.id ?? null) : null);
    const wanted = () => (o.part === "index" && shownList(app) === null) || adding() !== null;
    const mine = createMemo(() => (wanted() ? createLists(app.client, adding) : null));
    // How many are on a list is told with somebody's lists; whoever's this is, theirs that others may see.
    const by = () => (o.part === "header" && shownList(app) !== null ? (app.space.item?.author ?? null) : null);
    const theirs = createView<List>(app.client, () => { const person = by(); return person === null ? null : { view: "lists", args: { person } }; });
    const people = createMemo(() => (mine()?.rows() ?? []).filter((l) => l.style === PEOPLE).toSorted((a, b) => a.since.localeCompare(b.since)));
    return lists(o, {
      mine: people,
      ready: () => mine()?.ready() === true,
      shown: () => {
        const list = shownList(app);
        const author = by();
        if (list === null || author === null) return null;
        const row = theirs.row(list);
        return { name: row?.name ?? called(app.space.item), about: row?.about ?? words(app.space.item), open: row?.open ?? true, by: app.people.who(author).name, things: row?.things ?? 0 };
      },
      adding: () => { const id = adding(); return id === null ? null : { id, name: app.people.who(id).name }; },
      close: () => { app.open.set(null); },
      make: async (l) => {
        const list = newKey();
        const did = await app.act("create_list", { key: list, name: l.name, ...(l.about === "" ? {} : { about: l.about }), style: PEOPLE, open: l.open });
        return did.ok ? { ok: true, list } : did;
      },
      put: (place, thing, yes) => (yes ? app.act("put", { thing, place, shares: false }) : app.act("take_out", { thing, place })),
      linkTo: (list) => app.links.space(list),
      go: app.go,
      icon: app.icon,
    });
  },
});
