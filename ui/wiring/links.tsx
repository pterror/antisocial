import { createMemo, createResource } from "solid-js";
import type { Key, Row } from "../../client/index.ts";
import { LINK, PAGE, wordsOf } from "../blocks/pages.ts";
import { module, none } from "../compose.tsx";
import { called, refers, words } from "../item.ts";
import { createView, loadedOf } from "../live.ts";
import { links } from "../modules/links.tsx";
import { createLabels, labelsOn } from "../parts/labels.tsx";
import { leavesHere, namesOf, pagesHere, shownAs } from "../parts/notebook.ts";

const same = { equals: (a: readonly Key[], b: readonly Key[]) => a.join() === b.join() };

export default module({
  decode: none,
  about: { label: "Page links", description: "What the page shown links to, its tags, and the pages that link to it.", places: "layout", fields: {} },
  make: (o, app, of) => {
    const all = leavesHere(app, of);
    const pages = pagesHere(app, of);
    const labels = createLabels(app.client, () => app.space.thing);
    const page = createMemo(() => shownAs(app, PAGE)?.thing ?? null);
    const out = createMemo(() => refers(shownAs(app, PAGE)?.item, LINK), [], same);
    const back = createView<{ how: string; thing: Key; name: string | null }>(app.client, () => { const p = page(); return p === null ? null : { view: "backlinks", args: { thing: p, count: 200 } }; });
    const linking = createMemo(() => back.rows().filter((b) => b.how === LINK).map((b) => b.thing), [], same);
    // Pages of others may be linked to, or link here, without being in the notebook.
    const others = namesOf(app, createMemo(() => [...out(), ...linking()].filter((id) => !all().has(id)), [], same));
    const item = (id: Key) => all().get(id)?.item ?? others.row(id)?.item;
    // How each begins is asked once: the whole text would come again at every letter somebody writes there.
    const [begins] = createResource(createMemo(() => linking().flatMap((id) => { const w = wordsOf(item(id)); return w === null ? [] : [w]; }), [], same), async (things) => {
      if (things.length === 0) return new Map<Key, string>();
      const r = await app.client.once("thing", { things: [...things] });
      return new Map((r.ok ? (r.rows as unknown as Row[]) : []).map((t) => [t.thing, words(t.item).split("\n").find((l) => l !== "") ?? ""]));
    });
    return links(o, {
      page,
      tags: () => { const s = app.shown; return s === null ? [] : labelsOn(s).flatMap((l) => labels.row(l)?.name ?? []); },
      // One that isn't known yet, or isn't theirs to see, has nothing to call it by.
      out: () => out().filter((id) => item(id) !== undefined).map((id) => ({ id, get name() { return called(item(id)); } })),
      back: () => loadedOf(back, () => linking().map((id) => ({ id, get name() { return called(item(id)) || (back.rows().find((b) => b.thing === id)?.name ?? ""); }, get excerpt() { return begins()?.get(wordsOf(item(id)) ?? "") ?? ""; } }))),
      pages,
      link: (from, to) => app.act("refer_to", { thing: from, target: to, how: LINK }),
      linkTo: (id) => app.links.sub(id),
    });
  },
});
