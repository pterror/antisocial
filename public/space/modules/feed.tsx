/** What the space holds, as a list, and one item opened on its own. */
import { createEffect, createMemo, createSignal, For, Match, Show, Switch, type JSX } from "solid-js";
import { when, type Thing } from "../../things.ts";
import { useCommand, type Provide } from "../../use-command.ts";
import { Closed, ClosedHere, Empty, owner, Ready } from "../../common.tsx";
import { opt, options, type Obj } from "../options.ts";
import { createRead, readyValue } from "../read.ts";
import { sorted } from "../order.ts";
import { Windowed, type WindowedMotion } from "../windowed.tsx";

type Order = "newest" | "oldest" | "hot" | "top" | "active";

export interface FeedOptions {
  /** Which source the app hands the feed, by name: `items` (the shown container's), `followed`, `held` (every held container of the first of `kinds`), or one a part of the composition brings (`list`). The feed itself reads only the source it's handed. */
  source: string;
  kinds: string[];
  order: Order;
  /** Draw consecutive items by one author as a group. */
  group: boolean;
  /** Bind the list's keys. */
  keys: boolean;
  empty: string;
  /** Draw a container's items in time order as a windowed list; otherwise always whole (a grid a stylesheet lays out). */
  windowed: boolean;
  /** Said in place of the items where the viewer may not read the place shown, and under it. */
  closed: string;
  closedNote: string;
  /** Say each item that arrives from someone else to assistive technology as it comes, as a chat does (windowed lists only). */
  announce: boolean;
}

export const feedOptions = options({
  source: opt.text("items"),
  kinds: opt.texts(["message"]),
  order: opt.choice(["newest", "oldest", "hot", "top", "active"] as const, "newest"),
  group: opt.bool(false),
  keys: opt.bool(false),
  empty: opt.text("Nothing here yet."),
  windowed: opt.bool(true),
  closed: opt.text("This isn't shared with you."),
  closedNote: opt.text(""),
  announce: opt.bool(false),
});

export const decodeFeed = (o: Obj): FeedOptions => feedOptions.decode(o);

export const feedCommands = [
  { id: "feed.next", label: "Next post", category: "Timeline", keys: ["j"] },
  { id: "feed.previous", label: "Previous post", category: "Timeline", keys: ["k"] },
  { id: "feed.like", label: "Like post", category: "Timeline", keys: ["l"] },
  { id: "feed.reply", label: "Reply to post", category: "Timeline", keys: ["r"] },
] as const;

/**
 * Where a feed's items come from: a read, and what to ask it now. A source is a value the app hands
 * the feed (what's shown, what's followed, a list's people), so a new kind of source is a new value,
 * not a change here. `read` is the same function for as long as the feed lives, so an answer kept for
 * a key is drawn at once when it's asked again.
 */
export interface FeedSource {
  read: (key: string, depth: number) => Promise<Thing[]>;
  /** What to ask, and the container whose own items those are where they're one container's (paged when drawn in time order); null asks nothing. */
  ask: () => { key: string; container: string | null } | null;
}

export interface FeedNeeds {
  /** Tells when answers already given may be out of date. */
  changes: (listener: () => void) => () => void;
  /** A thing with what it contains, `depth` levels down. */
  thing: (id: string, depth: number) => Promise<Thing>;
  source: FeedSource;
  /** Up to `n` item ids in `container` of `kinds` after the cursor `after` (from the newest when none), and the cursor of the page after; a page may hold fewer than `n`. */
  page: (container: string, after: string | undefined, n: number, kinds: readonly string[]) => Promise<{ ids: readonly string[]; next: string | undefined }>;
  things: (ids: readonly string[], depth: number) => Promise<Thing[]>;
  provide: Provide;
  go: (url: string) => void;
  /** The viewer, whose own items a list marks. */
  mine: () => { id: string };
  shown: () => Thing | null;
  focus: () => string | null;
  order: () => Order;
  /** What the like key does to the selected item, if anything. */
  like: ((item: Thing) => void) | null;
  linkTo: (item: string) => string;
  up: () => string;
  /** Only items of a kind of content (`media`: with an image), or all. */
  only: () => string | null;
  /** Only the items this keeps (those carrying a chosen label), or all when null. */
  keep: () => ((item: Thing) => boolean) | null;
  drawItem: (item: Thing, depth: number) => JSX.Element;
  /** Motion for the list: a windowed one's facets, and settling one drawn whole after each render. */
  motion: WindowedMotion & { settle: (list: HTMLElement) => void };
  /** Told when a container's newest item is in view: the viewer has read to it. Where the composition keeps read state. */
  reached: ((container: string, to: { item: string; at: number }) => void) | null;
  /** The item a container's list starts at (the first the viewer hasn't read), where the composition keeps read state. */
  startAt: ((container: string) => Promise<string | null>) | null;
  /** Says an item that has just arrived to assistive technology. */
  say: (item: Thing) => void;
}

export function feed(o: FeedOptions, n: FeedNeeds) {
  return { draw: () => <Feed o={o} n={n} /> };
}

/** Items of a kind the feed shows, held and readable. */
const shownOf = (list: Thing[], kinds: string[]) => list.filter((t) => t.held && (kinds.includes(t.kind ?? "") || (t.kind === "message" && kinds.includes("message"))));

/** A container's own items in time order are windowed; ranked orders and merged feeds are drawn whole. */
function Feed(props: { o: FeedOptions; n: FeedNeeds }) {
  const { o, n } = props;
  /** The windowed list's container and direction, or null when the feed is drawn whole. */
  const windowed = createMemo(() => {
    const order = n.order();
    const container = n.source.ask()?.container ?? null;
    return container !== null && o.windowed && (order === "newest" || order === "oldest") && n.only() === null && n.keep() === null ? `${container} ${order}` : null;
  });
  return (
    <Switch fallback={<WholeFeed o={o} n={n} />}>
      <Match when={n.shown()?.held === false}>
        <ClosedHere text={o.closed} note={o.closedNote} />
      </Match>
      <Match when={n.focus()} keyed>
        {(focus) => <Focused n={n} id={focus} />}
      </Match>
      <Match when={windowed()} keyed>
        {(w) => {
          const [container = "", order] = w.split(" ");
          return <Windowed changes={n.changes} page={(c, after, size) => n.page(c, after, size, o.kinds)} things={n.things} provide={n.provide} go={n.go} container={container} fromEnd={order === "oldest"} label="Items" group={o.group} keys={o.keys} like={n.like} linkTo={n.linkTo} drawItem={n.drawItem} motion={n.motion} reached={n.reached} startAt={n.startAt} own={(t) => t.owner?.id === n.mine().id} arrived={o.announce ? n.say : null} />;
        }}
      </Match>
    </Switch>
  );
}

/** The source's items of the kinds shown: the feed's own kinds for one container's items, messages for a merge. */
function feedItems(o: FeedOptions, n: FeedNeeds): () => Thing[] {
  const read = createRead(n.changes, n.source.read, () => {
    const a = n.source.ask();
    return a === null ? null : ([a.key, 2] as const);
  });
  return () => shownOf(readyValue(read()) ?? [], n.source.ask()?.container === null ? ["message"] : o.kinds);
}

function WholeFeed(props: { o: FeedOptions; n: FeedNeeds }) {
  const { o, n } = props;
  const items = feedItems(o, n);
  const order = () => n.order();
  const list = createMemo(() => {
    const only = n.only();
    const keep = n.keep() ?? (() => true);
    return sorted(items(), order()).filter((t) => (only !== "media" || (t.typed?.kind === "message" && (t.typed.image !== null || t.typed.attachments.some((a) => a.type.startsWith("image/") || a.type.startsWith("video/"))))) && keep(t));
  });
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
    if (p) n.go(n.linkTo(p.id));
  }, () => o.keys && selected() !== undefined);
  return (
    <Show when={n.shown() !== null && n.source.ask() !== null}>
      <Show when={list().length > 0} fallback={<Empty>{o.empty}</Empty>}>
        <ol ref={listEl} class="items" aria-label="Items" data-order={order()} data-from={order() === "oldest" ? "end" : undefined}>
          <For each={list()}>
            {(t, i) => {
              const prev = () => list()[i() - 1];
              const grouped = () => {
                const p = prev();
                return o.group && p !== undefined && p.kind === t.kind && owner(p).id === owner(t).id && Math.abs(when(t) - when(p)) < 5 * 60 * 1000;
              };
              const dayStart = () => {
                const p = prev();
                return p === undefined || new Date(when(t)).toDateString() !== new Date(when(p)).toDateString();
              };
              return (
                <li data-key={t.id} data-state={i() === sel() ? "selected" : undefined} data-grouped={grouped() ? "" : undefined} data-day-start={dayStart() ? "" : undefined} aria-setsize={list().length} aria-posinset={i() + 1}>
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
function Focused(props: { n: FeedNeeds; id: string }) {
  const t = createRead(props.n.changes, props.n.thing, () => [props.id, 3] as const);
  return (
    <div class="focused">
      <a class="up" href={props.n.up()} rel="up">
        Back
      </a>
      <Ready load={t()}>{(item) => (
          <Show when={item.held} fallback={<Closed what="post" />}>
            {props.n.drawItem(item, 0)}
          </Show>
        )}</Ready>
    </div>
  );
}
