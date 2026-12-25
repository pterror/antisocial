/** What a place holds, as a list, and one item opened on its own. */
import { createEffect, createMemo, createSignal, For, Match, Show, Switch, type JSX } from "solid-js";
import type { Key, Row } from "../../client/index.ts";
import { Closed, ClosedHere, Empty, Ready } from "../../public/common.tsx";
import { opt, options } from "../../public/space/options.ts";
import { useCommand, type Provide } from "../../public/use-command.ts";
import { when } from "../item.ts";
import { loadedOf, type Live, type PlaceList } from "../live.ts";
import { Windowed, type WindowedMotion } from "../windowed.tsx";

export const feedOptions = options({
  /** Where the items come from, by name: `place` (what's shown), or a source another part of the composition brings. */
  source: opt.text("place"),
  /** What's drawn of them: what was said there, or the threads. */
  shows: opt.choice(["said", "threads"] as const, "said"),
  /** Drawn from the newest down, or as a chat from the oldest down to the newest. */
  order: opt.choice(["newest", "oldest"] as const, "newest"),
  /** Draw consecutive items by one author as a group. */
  group: opt.bool(false),
  /** Bind the list's keys. */
  keys: opt.bool(false),
  empty: opt.text("Nothing here yet."),
  /** Draw only what's in view, and more as it's scrolled to; otherwise always whole (a grid a stylesheet lays out). */
  windowed: opt.bool(true),
  /** Said in place of the items where the viewer may not read the place shown, and under it. */
  closed: opt.text("This isn't shared with you."),
  closedNote: opt.text(""),
  /** Say each item that arrives from someone else to assistive technology as it comes, as a chat does (windowed lists only). */
  announce: opt.bool(false),
});

export type FeedOptions = ReturnType<typeof feedOptions.decode>;

export const feedCommands = [
  { id: "feed.next", label: "Next post", category: "Timeline", keys: ["j"] },
  { id: "feed.previous", label: "Previous post", category: "Timeline", keys: ["k"] },
  { id: "feed.like", label: "Like post", category: "Timeline", keys: ["l"] },
  { id: "feed.reply", label: "Reply to post", category: "Timeline", keys: ["r"] },
] as const;

export interface FeedNeeds {
  /** What there is, newest first, and more of it further back. */
  list: PlaceList;
  /** What the list is of, so another is another list; null asks nothing. */
  of: () => Key | null;
  /** Another order than time, or fewer of them, as other parts of the composition chose; null for as they are. */
  arrange: () => ((rows: readonly Row[]) => readonly Row[]) | null;
  thing: (id: Key) => { thing: () => Row | null; live: Live<Row> };
  provide: Provide;
  go: (url: string) => void;
  me: Key;
  focus: () => Key | null;
  /** The item to go to in the list. */
  at: () => Key | null;
  /** What the like key does to the selected item, if anything. */
  like: ((row: Row) => void) | null;
  linkTo: (item: Key) => string;
  up: () => string;
  drawItem: (row: Row, depth: number, opened?: boolean) => JSX.Element;
  /** Motion for the list: a windowed one's facets, and settling one drawn whole after each render. */
  motion: WindowedMotion & { settle: (list: HTMLElement) => void };
  /** Where the composition keeps what's read. */
  reading: {
    /** The newest item is in view: the viewer has read to it. */
    reached: (place: Key, pos: number) => void;
    /** Where the first item is that the viewer hadn't read when they came; null for none, undefined while it isn't known. */
    first: () => number | null | undefined;
  } | null;
  /** Says an item that has just arrived to assistive technology. */
  say: (row: Row) => void;
}

export function feed(o: FeedOptions, n: FeedNeeds) {
  return { draw: () => <Feed o={o} n={n} /> };
}

function Feed(props: { o: FeedOptions; n: FeedNeeds }) {
  const { o, n } = props;
  const refused = () => n.of() !== null && n.list.refused() !== null;
  const windowed = createMemo(() => (o.windowed && n.arrange() === null ? n.of() : null));
  return (
    <Switch fallback={<WholeFeed o={o} n={n} />}>
      <Match when={refused()}>
        <ClosedHere text={o.closed} note={o.closedNote} />
      </Match>
      <Match when={n.focus()} keyed>
        {(focus) => <Focused n={n} id={focus} />}
      </Match>
      <Match when={windowed()} keyed>
        {(place) => (
          <Windowed list={n.list} place={place} provide={n.provide} go={n.go} fromEnd={o.order === "oldest"} label="Items" group={o.group} keys={o.keys} like={n.like} linkTo={n.linkTo} drawItem={n.drawItem} motion={n.motion} reading={n.reading} at={n.at} own={(r) => r.item?.author === n.me} arrived={o.announce ? n.say : null} empty={<Empty>{o.empty}</Empty>} />
        )}
      </Match>
    </Switch>
  );
}

function WholeFeed(props: { o: FeedOptions; n: FeedNeeds }) {
  const { o, n } = props;
  const list = createMemo(() => {
    const rows = n.list.rows();
    const arrange = n.arrange();
    return arrange !== null ? arrange(rows) : o.order === "oldest" ? rows.toReversed() : rows;
  });
  // All of it is drawn, so all of it is asked for.
  createEffect(() => { if (n.list.ready() && !n.list.whole()) n.list.older(200); });
  const [sel, setSel] = createSignal(-1);
  let listEl: HTMLOListElement | undefined;
  createEffect(() => {
    list();
    if (listEl) n.motion.settle(listEl);
  });
  const selected = () => list()[sel()];
  const keyed = () => o.keys;
  useCommand(n.provide, "feed.next", () => { setSel((i) => Math.min(list().length - 1, i + 1)); }, keyed);
  useCommand(n.provide, "feed.previous", () => { setSel((i) => Math.max(0, i - 1)); }, keyed);
  useCommand(n.provide, "feed.like", () => {
    const p = selected();
    if (p) n.like?.(p);
  }, () => o.keys && n.like !== null && selected() !== undefined);
  useCommand(n.provide, "feed.reply", () => {
    const p = selected();
    if (p) n.go(n.linkTo(p.thing));
  }, () => o.keys && selected() !== undefined);
  return (
    <Show when={n.of() !== null && n.list.ready()}>
      <Show when={list().length > 0} fallback={<Empty>{o.empty}</Empty>}>
        <ol ref={listEl} class="items" aria-label="Items" data-order={o.order} data-from={o.order === "oldest" ? "end" : undefined}>
          <For each={list()}>
            {(t, i) => {
              const prev = () => list()[i() - 1];
              const grouped = () => {
                const p = prev();
                return o.group && p !== undefined && p.item?.author === t.item?.author && Math.abs(when(t.item) - when(p.item)) < 5 * 60 * 1000;
              };
              const dayStart = () => {
                const p = prev();
                return p === undefined || new Date(when(t.item)).toDateString() !== new Date(when(p.item)).toDateString();
              };
              return (
                <li data-key={t.thing} data-state={i() === sel() ? "selected" : undefined} data-grouped={grouped() ? "" : undefined} data-day-start={dayStart() ? "" : undefined} aria-setsize={list().length} aria-posinset={i() + 1}>
                  {n.drawItem(t, 0)}
                </li>
              );
            }}
          </For>
        </ol>
      </Show>
    </Show>
  );
}

/** One item opened on its own: its parts, its replies in full, and a way back. */
function Focused(props: { n: FeedNeeds; id: Key }) {
  const { thing, live } = props.n.thing(props.id);
  return (
    <div class="focused">
      <a class="up" href={props.n.up()} rel="up">
        Back
      </a>
      <Ready load={live.refused() !== null ? { state: "ready" as const, value: null } : loadedOf(live, thing)}>
        {(item) => (
          <Show when={item?.item === undefined ? null : item} fallback={<Closed what="post" />}>
            {(row) => props.n.drawItem(row(), 0)}
          </Show>
        )}
      </Ready>
    </div>
  );
}
