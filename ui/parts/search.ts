/** What's found everywhere for some words, or lately where there are none, a page at a time. */
import { createEffect, createMemo, createResource, createSignal, on, type Accessor } from "solid-js";
import type { Client, Item, Key, Row } from "../../client/index.ts";
import type { Loaded } from "../../public/space/read.ts";
import { count, words as said } from "../item.ts";
import { createView, type Live } from "../live.ts";
import { filesOf } from "../modules/attachments.tsx";
import { isPerson } from "./chain.ts";
import type { Found } from "./find.ts";

export interface Search {
  /** `items` for whatever there is, `posts` for what's on people's own pages, `said` for that and what's said in places. */
  find: "items" | "posts" | "said" | "people" | "places";
  /** Only what has these. */
  has: readonly ("link" | "image")[];
  sort: "newest" | "top";
}

export interface Results {
  rows: Accessor<Loaded<readonly Row[]>>;
  /** Asks for more, or null where there are none. */
  more: Accessor<(() => void) | null>;
  fetching: Accessor<boolean>;
}

const LINK = /https?:\/\/|\]\(/;
const HAS: Readonly<Record<Search["has"][number], (r: Row) => boolean>> = {
  link: (r) => LINK.test(said(r.item)),
  image: (r) => filesOf(r).some((f) => f.type.startsWith("image/")),
};
/** Whether a thing is somewhere people talk or keep things, rather than something said. */
const isPlace = (i: Item | undefined): boolean => i?.is?.community !== undefined || i?.is?.channel !== undefined;
const places = (r: Row): readonly unknown[] => { const p: unknown = (r as unknown as { places?: unknown }).places; return Array.isArray(p) ? p : []; };
const FIND: Readonly<Record<Search["find"], (r: Row) => boolean>> = {
  items: () => true,
  said: (r) => !isPerson(r.item) && !isPlace(r.item),
  // What answers a post is in the post.
  posts: (r) => r.item?.author != null && !isPlace(r.item) && (places(r).includes(r.item.author) || r.place === r.item.author),
  people: (r) => isPerson(r.item),
  places: (r) => isPlace(r.item),
};

const liked = (r: Row): number => count(r.item, "liked") + count(r.item, "repost") + count(r.item, "refers reply");
/** The most the server gives of one view. */
const MOST = 200;

/** `n` at a time. The server finds by words only, the newest first; what else is asked is looked for among those. */
export function createSearch(client: Client, ask: () => (Search & { words: string }) | null, n: number, o: { lately: () => Live<Row>; people: (words: string, count: number) => Promise<Found[]> }): Results {
  const [want, setWant] = createSignal(n);
  const [reach, setReach] = createSignal(n);
  const question = createMemo(() => JSON.stringify(ask()));
  createEffect(on(question, () => { setWant(n); setReach(n); }, { defer: true }));
  const words = () => ask()?.words.trim() ?? "";
  const byWords = createView(client, () => (words() === "" || ask()?.find === "people" ? null : { view: "search", args: { words: words(), count: reach(), ...(ask()?.find === "posts" || ask()?.find === "said" ? { kind: "said" } : {}) } }), { hold: true });
  // Their handles are found another way than words are.
  const [people] = createResource(() => (words() !== "" && ask()?.find === "people" ? { words: words(), count: want() } : null), (q) => o.people(q.words, q.count));
  const found = createMemo((): readonly Key[] => people.latest?.map((p) => p.id) ?? [], [], { equals: (a, b) => a.join() === b.join() });
  const persons = createView(client, () => (found().length === 0 ? null : { view: "thing", args: { things: [...found()] } }), { hold: true });
  const live = (): Live<Row> => (words() === "" ? o.lately() : byWords);
  const kept = createMemo((): readonly Row[] => {
    const a = ask();
    if (a === null) return [];
    if (words() !== "" && a.find === "people") return found().flatMap((id) => persons.row(id) ?? []);
    return live().rows().filter((r) => FIND[a.find](r) && a.has.every((h) => HAS[h](r)));
  });
  /** An order that liking one of them doesn't change under the pointer: each is placed by what it had when it was found. */
  const had = new Map<string, number>();
  const rows = createMemo(() => {
    if (ask()?.sort !== "top") return kept().slice(0, want());
    for (const r of kept()) if (!had.has(r.thing)) had.set(r.thing, liked(r));
    return kept().toSorted((a, b) => (had.get(b.thing) ?? 0) - (had.get(a.thing) ?? 0)).slice(0, want());
  });
  const whole = () => words() === "" || live().ids().length < reach() || reach() >= MOST;
  createEffect(() => { if (ask() !== null && ask()?.find !== "people" && live().ready() && kept().length < want() && !whole()) setReach(Math.min(MOST, reach() * 2)); });
  const ready = () => (ask()?.find === "people" && words() !== "" ? people.state === "ready" && (found().length === 0 || persons.ready()) : live().ready() && (rows().length > 0 || whole()));
  return {
    rows: () => { const no = live().refused(); return no !== null ? { state: "error", message: no.why } : ready() ? { state: "ready", value: rows() } : { state: "loading" }; },
    more: () => {
      const more = ask()?.find === "people" ? found().length >= want() : kept().length > want() || !whole();
      return more ? () => { setWant(want() + n); } : null;
    },
    fetching: () => (ask()?.find === "people" ? people.loading : live().ids().length < want() && !whole()),
  };
}
