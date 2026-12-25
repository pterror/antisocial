/** The viewer's notebook, which is the space: its pages, and those in them, as the world keeps them (`blocks/pages.ts`). */
import { createMemo, mapArray, type Accessor } from "solid-js";
import * as Y from "yjs";
import { newKey, NOBODY, type Client, type Item, type Key, type Row } from "../../client/index.ts";
import { openText, type Together } from "../../client/text.ts";
import type { Answered } from "../../public/failure.tsx";
import { beginWords, DATABASE, JOURNAL, makePage, PAGE, wordsOf, type Act } from "../blocks/pages.ts";
import { answered, shared, type App } from "../compose.tsx";
import { called, styleOf } from "../item.ts";
import { createView, type Live } from "../live.ts";

/** A page where it's listed: in the notebook, or in another page. */
export interface Leaf {
  readonly id: Key;
  readonly item: Item | undefined;
  readonly name: string;
  readonly kind: string;
  readonly pages: readonly Leaf[];
  /** Whether it's another's that is only pointed at from here. */
  readonly pointed: boolean;
}

const KINDS = [PAGE, JOURNAL, DATABASE] as const;
/** How many pages one view has at most; as many as a server gives at once by default. */
const AT_ONCE = 1000;

/** Places in a place at any depth, by their keys. */
interface Under {
  ids: Accessor<readonly Key[]>;
  row: (id: Key) => Row | undefined;
  /** Whether all of them are known, and not only the first ones. */
  whole: () => boolean;
}

/** Those after `after`, by when they were made: as many as one view has, and after them the rest. */
function under(client: Client, place: Accessor<Key | null>, after: Accessor<Key | null> = () => null): Under & { live: Live<Row> } {
  const live = createView(client, () => {
    const [p, a] = [place(), after()];
    return p === null ? null : { view: "pages", args: { place: p, styles: [...KINDS], count: AT_ONCE, ...(a === null ? {} : { after: a }) } };
  }, { hold: true });
  // The server has never heard of those that are only being made.
  const theirs = createMemo(() => live.ids().filter((id) => live.row(id)?.waiting === undefined));
  const full = createMemo(() => theirs().length >= Math.min(AT_ONCE, client.hello?.max_rows ?? AT_ONCE));
  /** The rest begins where it began, also when one of these goes and the first of those is here too. */
  const last = createMemo<Key | null>((was) => (!full() ? null : was !== null && theirs().includes(was) ? was : theirs().at(-1) ?? null), null);
  const rest = createMemo(() => (full() ? under(client, place, last) : null));
  return {
    live,
    ids: createMemo(() => { const more = rest(); return more === null ? live.ids() : [...new Set([...live.ids(), ...more.ids()])]; }),
    row: (id) => live.row(id) ?? rest()?.row(id),
    whole: () => live.ready() && rest()?.whole() !== false,
  };
}

interface Notebook {
  live: Live<Row>;
  whole: () => boolean;
  leaves: Accessor<readonly Leaf[]>;
}

/**
 * The pages of the space. Those of others that its keeper put in it are only pointed at, which the
 * view of what's in it at any depth leaves out: they're found directly in it, each with its own.
 * A page that's in itself, by way of others, ends there.
 */
export const notebook = shared((app): Notebook => {
  const { client, space: { thing: top } } = app;
  const own = under(client, () => top);
  const direct = createView(client, () => ({ view: "holds", args: { place: top } }));
  const isPage = (r: Row | undefined): r is Row => r !== undefined && (KINDS as readonly string[]).includes(styleOf(r.item));
  const pointed = createMemo(() => direct.ids().filter((id) => { const r = direct.row(id); return r?.shares === false && isPage(r); }), [], { equals: (a, b) => a.join() === b.join() });
  const theirs = createMemo(mapArray(pointed, (id) => under(client, () => id)));
  const row = (id: Key): Row | undefined => {
    const r = own.row(id) ?? direct.row(id);
    if (r !== undefined) return r;
    for (const u of theirs()) { const x = u.row(id); if (x !== undefined) return x; }
    return undefined;
  };
  const order = (a: Row, b: Row): number => {
    const [x, y] = [a.rank ?? null, b.rank ?? null];
    return x !== y ? (x === null ? 1 : y === null ? -1 : x < y ? -1 : 1) : a.pos - b.pos;
  };
  /** The keys of what's directly in each, in its order. */
  const within = createMemo(() => {
    const by = new Map<Key, Row[]>();
    const put = (place: Key, r: Row) => {
      const all = by.get(place);
      if (all === undefined) by.set(place, [r]);
      else all.push(r);
    };
    for (const u of [own, ...theirs()]) for (const id of u.ids()) { const r = u.row(id); if (r?.place !== undefined && isPage(r)) put(r.place, r); }
    for (const id of pointed()) { const r = direct.row(id); if (r !== undefined) put(top, r); }
    return new Map([...by].map(([place, rows]) => [place, rows.sort(order).map((r) => r.thing)]));
  });
  const inside = (place: Key, above: readonly Key[]): Accessor<readonly Leaf[]> => {
    const ids = createMemo(() => [...new Set(within().get(place) ?? [])].filter((id) => !above.includes(id)), [], { equals: (a, b) => a.join() === b.join() });
    return createMemo(mapArray(ids, (id): Leaf => {
      const pages = inside(id, [...above, id]);
      return {
        id,
        get item() { return row(id)?.item; },
        get name() { return called(row(id)?.item); },
        get kind() { return styleOf(row(id)?.item); },
        get pages() { return pages(); },
        get pointed() { return pointed().includes(id); },
      };
    }));
  };
  return { live: own.live, whole: own.whole, leaves: inside(top, [top]) };
});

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

const writing = (page: Key) => ({ thing: page, acts: ["write"] });

/** Whether the viewer may write on the page shown, their own at once; null while that isn't known. */
export const mayWrite = shared((app) => {
  const page = createMemo(() => shownAs(app, PAGE, JOURNAL)?.thing ?? null);
  // A copy says who wrote what it's of for as long as it says the same.
  const own = () => { const item = app.shown?.item; return (item?.copied?.by ?? item?.author) === app.me; };
  const may = createView<{ act: string; yes: boolean }>(app.client, () => { const p = page(); return p === null || own() || app.me === NOBODY ? null : { view: "may", args: writing(p) }; });
  return (): boolean | null => own() || (app.me === NOBODY || may.refused() !== null ? false : may.ready() ? may.rows().some((r) => r.yes) : null);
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

/** What's kept along with what somebody writes, to say where it was meant for should the server refuse it. */
export interface MeantFor {
  readonly page: Key;
  readonly name: string;
}
export const meantFor = (page: Key, name: string) => ({ page, name }) satisfies MeantFor;

/** A page's words where there are none, for somebody who may not begin them. */
function nothing(): Together {
  const doc = new Y.Doc();
  const never = () => () => undefined;
  return { doc, body: doc.getText("body"), ready: Promise.resolve(), over: new Promise(() => undefined), refusal: null, onRefusal: never, onComing: never, flush: () => undefined, close: () => { doc.destroy(); } };
}

/** Opens what's written on a page, which is begun where nothing ever was, by whoever may write; null while it isn't known whether they do. */
export const openWords = shared((app, of) => {
  const item = pageItem(app, of);
  return (page: Key, write: boolean | null): Together => {
    const there = wordsOf(item(page));
    const note = () => meantFor(page, called(item(page)));
    if (there !== null) return openText(app.client, there, write ?? app.client.once("may", writing(page)).then((r) => r.ok && r.rows.some((x) => x.yes === true)), note);
    if (write !== true) return nothing();
    const words = newKey();
    void doAll(app, beginWords(page, words));
    return openText(app.client, words, true, note);
  };
});

/** How long a copy that's there may take to say where its words are, in ms. */
const WORDS_MS = 5000;

/** Copies a page and what's in it into the notebook, and says once all of it is there. */
export const copyPage = shared((app, of) => { const item = pageItem(app, of); return (page: Key) => copied(app, page, wordsOf(item(page)) !== null); });

async function copied(app: App, page: Key, written: boolean): Promise<Answered & { page?: Key }> {
  const { client } = app;
  const copy = newKey();
  const { done } = client.act("copy", { thing: page, place: app.space.thing, key: copy });
  if (client.status !== "live") return { ok: false, reason: "You're offline. The copy is made once you're back." };
  const o = await done;
  if (!o.ok) return { ok: false, reason: o.why };
  // Of more than a little, the first part is there by now, and it's shown once the last is.
  const made = client.open("copying");
  const shown = client.open("thing", { things: [copy] });
  let late: ReturnType<typeof setTimeout> | undefined;
  try {
    const answer = await new Promise<Answered & { page?: Key }>((yes) => {
      const look = () => {
        const item = shown.current ? (shown.rows.get(copy) as unknown as Row | undefined)?.item : undefined;
        // Rarely it's there a moment before its words are said to be its own. Gone to then, it would be begun anew.
        if (item != null && written && wordsOf(item) === null) late ??= setTimeout(() => { yes({ ok: false, reason: "The copy is made, but not all of it is here yet. You'll find it among your pages." }); }, WORDS_MS);
        else if (item != null) yes({ ok: true, page: copy });
        else if (made.current && shown.current && ![...made.rows.values()].some((r) => r.key === copy)) yes({ ok: false, reason: "It couldn't be copied." });
      };
      shown.watch(look);
      made.watch(look);
      look();
    });
    // It looks the same as what it's a copy of, so it's to be drawn as soon as it's gone to: its words are held for a moment.
    const words = wordsOf((shown.rows.get(copy) as unknown as Row | undefined)?.item);
    if (answer.ok && words !== null) await client.once("text", { thing: words });
    return answer;
  } finally {
    clearTimeout(late);
    made.close();
    shown.close();
  }
}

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
