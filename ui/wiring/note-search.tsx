import { createMemo, createSignal, onCleanup } from "solid-js";
import type { Key } from "../../client/index.ts";
import { wordsOf } from "../blocks/pages.ts";
import { module } from "../compose.tsx";
import { words } from "../item.ts";
import { createView, loadedOf } from "../live.ts";
import { noteSearch, noteSearchOptions, wordsIn, type NoteHit } from "../modules/note-search.tsx";
import { leavesHere } from "../parts/notebook.ts";

/** How long after something was written it's among what can be found, in ms, but for long texts. */
const SETTLED_MS = 1500;

export default module({
  decode: noteSearchOptions.decode,
  about: { label: "Note search", description: "Finds pages of the notebook by what's written on them.", places: "layout", fields: noteSearchOptions.fields },
  make: (o, app, of) => {
    const all = leavesHere(app, of);
    const [asked, ask] = createSignal<string | null>(null);
    // Pages of others are only pointed at, so what's in them isn't in the notebook.
    const places = createMemo((): Key[] => [app.space.thing, ...[...all().values()].filter((l) => l.pointed).map((l) => l.id)], [], { equals: (a, b) => a.join() === b.join() });
    // What they write is found about a second after, which the server doesn't tell a search that's open: so it's asked again then.
    const [turn, setTurn] = createSignal(0);
    let soon: ReturnType<typeof setTimeout> | undefined;
    const later = () => {
      clearTimeout(soon);
      soon = setTimeout(() => { setTurn((n) => 1 - n); }, SETTLED_MS);
    };
    // They may have written right before this was opened, too.
    later();
    onCleanup(app.client.onWaiting(later));
    onCleanup(() => { clearTimeout(soon); });
    // Another count makes it another question.
    const found = createView(app.client, () => { const text = asked(); return text === null ? null : { view: "search_in", args: { words: text, places: places(), count: o.n + turn() } }; }, { hold: true });
    return noteSearch(o, {
      ask,
      found: () => loadedOf(found, () => found.rows().flatMap((h): NoteHit[] => {
        if (all().has(h.thing)) return [{ page: h.thing, text: null }];
        return h.place !== undefined && all().has(h.place) && wordsOf(all().get(h.place)?.item) === h.thing ? [{ page: h.place, text: h.cut === true ? (h.excerpt ?? "").replaceAll("\u0002", "").replaceAll("\u0003", "") : words(h.item) }] : [];
      })),
      named: (typed) => [...all().values()].filter((l) => { const has = wordsIn(l.name); return typed.every((t) => has.some((h) => h.startsWith(t))); }).map((l) => l.id),
      nameOf: (id) => all().get(id)?.name ?? "",
      linkTo: (id) => app.links.sub(id),
    });
  },
});
