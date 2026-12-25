/** The viewer's notebook, which is the space: its pages, and those in them, as the world keeps them (`blocks/pages.ts`). */
import { createMemo, mapArray, type Accessor } from "solid-js";
import { newKey, type Client, type Item, type Key, type Row } from "../../client/index.ts";
import { openText, type Together } from "../../client/text.ts";
import type { Answered } from "../../public/failure.tsx";
import { blocksIn } from "../blocks/blocks.ts";
import { beginWords, DATABASE, JOURNAL, makePage, PAGE, wordsOf, type Act } from "../blocks/pages.ts";
import { answered, shared, type App } from "../compose.tsx";
import { called, facts, styleOf } from "../item.ts";
import { createView, type Live } from "../live.ts";
import { createMay } from "./may.ts";

/** A page where it's listed: in the notebook, or in another page. */
export interface Leaf {
  readonly id: Key;
  readonly item: Item | undefined;
  readonly name: string;
  readonly kind: string;
  readonly pages: readonly Leaf[];
}

interface Inside {
  live: Live<Row>;
  leaves: Accessor<readonly Leaf[]>;
}

const KINDS: ReadonlySet<string> = new Set([PAGE, JOURNAL, DATABASE]);

/** What's in a place, place by place, as the server has no view of all that's in it at any depth. A page that's in itself, by way of others, ends there. */
function inside(client: Client, place: Key, above: readonly Key[]): Inside {
  const live = createView(client, () => ({ view: "holds", args: { place } }));
  const ids = createMemo(() => live.ids().filter((id) => !above.includes(id) && KINDS.has(styleOf(live.row(id)?.item))), [], { equals: (a, b) => a.join() === b.join() });
  const leaves = mapArray(ids, (id): Leaf => {
    const in_ = inside(client, id, [...above, id]);
    return {
      id,
      get item() { return live.row(id)?.item; },
      get name() { return called(live.row(id)?.item); },
      get kind() { return styleOf(live.row(id)?.item); },
      get pages() { return in_.leaves(); },
    };
  });
  return { live, leaves: createMemo(leaves) };
}

export const notebook = shared((app) => inside(app.client, app.space.thing, [app.space.thing]));

/** All of them, each once, in the tree's order. */
export const leavesHere = shared((app, of) => {
  const top = notebook(app, of);
  return createMemo(() => {
    const out = new Map<Key, Leaf>();
    const walk = (leaves: readonly Leaf[]) => {
      for (const l of leaves) {
        if (out.has(l.id)) continue;
        out.set(l.id, l);
        walk(l.pages);
      }
    };
    walk(top.leaves());
    return out;
  });
});

/** Those one writes on, without the journals and databases they may be in. */
export const pagesHere = shared((app, of) => {
  const all = leavesHere(app, of);
  return createMemo(() => [...all().values()].filter((l) => l.kind === PAGE));
});

/** Pages whose title holds `text`, those that start with it first. */
export const pagesLike = shared((app, of) => {
  const all = pagesHere(app, of);
  return (text: string): { id: Key; title: string }[] => {
    const want = text.toLowerCase();
    const found = all().map((p) => ({ id: p.id, title: p.name })).filter((p) => p.title.toLowerCase().includes(want));
    return found.sort((a, b) => Number(!a.title.toLowerCase().startsWith(want)) - Number(!b.title.toLowerCase().startsWith(want)));
  };
});

/** The page shown, by its kind; null where none is, or it isn't theirs to see. */
export const shownAs = (app: App, ...kinds: string[]): Row | null => (app.shown !== null && kinds.includes(styleOf(app.shown.item)) ? app.shown : null);

/** Whether the viewer may write on the page shown: their own at once, others' when the server has said so. */
export const mayWrite = shared((app) => {
  const page = createMemo(() => shownAs(app, PAGE, JOURNAL)?.thing ?? null);
  const own = () => app.shown?.item?.author === app.me;
  const may = createMay(app, () => (own() ? null : page()), ["write"]);
  return () => own() || may("write");
});

/** Does the acts, in their order, all shown at once; what came of the first that failed, or of them all. */
export const doAll = async (app: App, acts: readonly Act[]): Promise<Answered> => {
  const out = await Promise.all(acts.map(([name, args]) => answered(app.client.act(name, args))));
  return out.find((o) => !o.ok) ?? { ok: true };
};

/** What a page says it is, from the notebook where it's known already. */
export const pageItem = shared((app, of) => {
  const all = leavesHere(app, of);
  return (page: Key): Item | undefined => (app.shown?.thing === page ? app.shown.item : undefined) ?? all().get(page)?.item;
});

/** Opens what's written on a page, which is begun where nothing ever was, by whoever may write. */
export const openWords = shared((app, of) => {
  const item = pageItem(app, of);
  return (page: Key, write: boolean): Together => {
    const there = wordsOf(item(page));
    if (there !== null) return openText(app.client, there, write);
    const words = newKey();
    void doAll(app, beginWords(page, words));
    return openText(app.client, words, write);
  };
});

/** The words of a page as blocks, as they are now. */
async function blocksOf(client: Client, words: Key) {
  const t = openText(client, words, false);
  await t.ready;
  const blocks = blocksIn(t.doc);
  t.close();
  return blocks;
}

/** The pages in a place, once they're known: as they were last where there's no connection. */
async function pagesIn(client: Client, place: Key): Promise<Row[]> {
  const v = client.open("holds", { place });
  await new Promise<void>((yes) => {
    const known = () => { if (v.state !== "waiting") yes(); };
    v.watch(known);
    known();
  });
  const rows = v.ids.flatMap((id) => (v.rows.get(id) as unknown as Row | undefined) ?? []);
  v.close();
  return rows.filter((r) => KINDS.has(styleOf(r.item)));
}

/**
 * Copies a page and what's in it into the notebook, as acts like any others: the server's own `copy`
 * leaves out what kinds of block a text is made of. Links among what's copied are among the copies.
 */
export const copyPage = shared((app, of) => {
  const item = pageItem(app, of);
  return async (page: Key): Promise<Answered & { page?: Key }> => {
    const acts: Act[] = [];
    const later: (() => Act[])[] = [];
    const copies = new Map<Key, Key>();
    const one = async (id: Key, item: Item | undefined, into: Key): Promise<Key> => {
      const words = wordsOf(item);
      const { page: copy, acts: making } = makePage(into, called(item), { style: styleOf(item), blocks: words === null ? [] : await blocksOf(app.client, words) });
      copies.set(id, copy);
      acts.push(...making);
      for (const f of facts(item, "field")) acts.push(["set_field", { place: copy, name: f.name, type: f.type, rank: f.rank }]);
      for (const d of facts(item, "detail")) acts.push(["set_detail", { thing: copy, label: d.label, value: d.value }]);
      const labels = facts(item, "labeled").map((l) => l.label).filter((l) => l !== undefined);
      if (labels.length > 0) acts.push(["label_it", { thing: copy, labels }]);
      later.push(() => (item?.refers ?? []).filter((r) => r.how === "link").map((r): Act => ["refer_to", { thing: copy, target: copies.get(r.to) ?? r.to, how: r.how }]));
      for (const inside of await pagesIn(app.client, id)) if (!copies.has(inside.thing)) await one(inside.thing, inside.item, copy);
      return copy;
    };
    const copy = await one(page, item(page), app.space.thing);
    const done = await doAll(app, [...acts, ...later.flatMap((l) => l())]);
    return done.ok ? { ...done, page: copy } : done;
  };
});

/** Makes a page and goes there at once. */
export function addPage(app: App, into: Key, name: string, style = PAGE): Promise<Answered> {
  const { page, acts } = makePage(into, name, { style });
  const done = doAll(app, acts);
  app.go(app.links.sub(page));
  return done;
}

/** Pages by their keys, also those that aren't in the notebook. */
export function namesOf(app: App, ids: () => readonly Key[]) {
  return createView(app.client, () => (ids().length === 0 ? null : { view: "thing", args: { things: [...ids()] } }), { hold: true });
}
