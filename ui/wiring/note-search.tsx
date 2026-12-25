import type { Key, Row } from "../../client/index.ts";
import { wordsOf } from "../blocks/pages.ts";
import { module } from "../compose.tsx";
import { words } from "../item.ts";
import { noteSearch, noteSearchOptions, wordsIn, type NoteHit } from "../modules/note-search.tsx";
import { leavesHere } from "../parts/notebook.ts";

export default module({
  decode: noteSearchOptions.decode,
  about: { label: "Note search", description: "Finds pages of the notebook by what's written on them.", places: "layout", fields: noteSearchOptions.fields },
  make: (o, app, of) => {
    const all = leavesHere(app, of);
    return noteSearch(o, {
      search: async ({ text, n }) => {
        const pageOf = new Map<Key, Key>([...all()].flatMap(([id, l]) => { const w = wordsOf(l.item); return w === null ? [] : [[w, id] as const]; }));
        const r = await app.client.once("search_in", { words: text, places: [app.space.thing, ...all().keys()], count: n });
        if (!r.ok) throw new Error(r.why);
        const hits = (r.rows as unknown as Row[]).flatMap((h): NoteHit[] => {
          const page = pageOf.get(h.thing);
          return page !== undefined ? [{ page, text: words(h.item) }] : all().has(h.thing) ? [{ page: h.thing, text: null }] : [];
        });
        return { hits, next: null };
      },
      named: (typed) => [...all().values()].filter((l) => { const has = wordsIn(l.name); return typed.every((t) => has.some((h) => h.startsWith(t))); }).map((l) => l.id),
      nameOf: (id) => all().get(id)?.name ?? "",
      linkTo: (id) => app.links.sub(id),
    });
  },
});
