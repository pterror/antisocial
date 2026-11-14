/** What the space holds, as a list, and one item opened on its own. */
import { createEffect, createMemo, createSignal, For, Match, Show, Switch, type JSX } from "solid-js";
import { messages, when, type Thing } from "../../things.ts";
import { useCommand, type Provide } from "../../use-command.ts";
import { Closed, Empty, owner, Ready } from "../../common.tsx";
import { opt, options, type Obj } from "../options.ts";
import { createRead, readyValue } from "../read.ts";
import { sorted } from "../order.ts";
import { Windowed, type WindowedMotion } from "../windowed.tsx";

type Order = "newest" | "oldest" | "hot" | "top" | "active";

export interface FeedOptions {
  /** Where items come from: the shown container, the containers the viewer follows, or every held one of a kind. */
  source: "items" | "followed" | "held";
  kinds: string[];
  order: Order;
  /** Draw consecutive items by one author as a group. */
  group: boolean;
  /** Bind the list's keys. */
  keys: boolean;
  empty: string;
  /** Draw a container's items in time order as a windowed list; otherwise always whole (a grid a stylesheet lays out). */
  windowed: boolean;
  /** Say each item that arrives from someone else to assistive technology as it comes, as a chat does (windowed lists only). */
  announce: boolean;
}

export const feedOptions = options({
  source: opt.choice(["items", "followed", "held"] as const, "items"),
  kinds: opt.texts(["message"]),
  order: opt.choice(["newest", "oldest", "hot", "top", "active"] as const, "newest"),
  group: opt.bool(false),
  keys: opt.bool(false),
  empty: opt.text("Nothing here yet."),
  windowed: opt.bool(true),
  announce: opt.bool(false),
});

export const decodeFeed = (o: Obj): FeedOptions => feedOptions.decode(o);

export const feedCommands = [
  { id: "feed.next", label: "Next post", category: "Timeline", keys: ["j"] },
  { id: "feed.previous", label: "Previous post", category: "Timeline", keys: ["k"] },
  { id: "feed.like", label: "Like post", category: "Timeline", keys: ["l"] },
  { id: "feed.reply", label: "Reply to post", category: "Timeline", keys: ["r"] },
] as const;

export interface FeedNeeds {
  /** Tells when answers already given may be out of date. */
  changes: (listener: () => void) => () => void;
  /** A thing with what it contains, `depth` levels down. */
  thing: (id: string, depth: number) => Promise<Thing>;
  /** The newest `n` items in the containers a follows container relates to. */
  followed: (follows: string, n: number, depth: number) => Promise<Thing[]>;
  /** A container's own items. */
  items: (container: string, depth: number) => Promise<Thing[]>;
  /** Every held thing of a kind. */
  held: (kind: string, depth: number) => Promise<Thing[]>;
  /** Up to `n` item ids in `container` of `kinds` after the cursor `after` (from the newest when none), and the cursor of the page after; a page may hold fewer than `n`. */
  page: (container: string, after: string | undefined, n: number, kinds: readonly string[]) => Promise<{ ids: readonly string[]; next: string | undefined }>;
  things: (ids: readonly string[], depth: number) => Promise<Thing[]>;
  provide: Provide;
  go: (url: string) => void;
  /** The viewer's own posts and follows containers. */
  mine: () => { id: string; posts: string | null; follows: string | null };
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
    const shown = n.shown();
    return shown !== null && o.windowed && o.source === "items" && (order === "newest" || order === "oldest") && n.only() === null && n.keep() === null ? `${shown.id} ${order}` : null;
  });
  return (
    <Switch fallback={<WholeFeed o={o} n={n} />}>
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

function feedItems(o: FeedOptions, n: FeedNeeds): () => Thing[] {
  const followed = createRead(n.changes, n.followed, () => {
    const follows = n.mine().follows;
    return o.source === "followed" && follows !== null ? [follows, 50, 2] as const : null;
  });
  const own = createRead(n.changes, n.items, () => {
    const posts = n.mine().posts;
    return o.source === "followed" && posts !== null ? [posts, 2] as const : null;
  });
  const held = createRead(n.changes, n.held, () => (o.source === "held" ? [o.kinds[0] ?? "", 2] as const : null));
  const inside = createRead(n.changes, n.items, () => {
    const container = n.shown()?.id ?? null;
    return o.source === "items" && container !== null ? [container, 2] as const : null;
  });
  const ready = (l: () => import("../read.ts").Loaded<Thing[]>) => readyValue(l()) ?? [];
  return () => {
    if (o.source === "followed") return shownOf([...ready(followed), ...ready(own)], ["message"]);
    if (o.source === "held") return shownOf(ready(held).flatMap(messages), ["message"]);
    return shownOf(ready(inside), o.kinds);
  };
}

function WholeFeed(props: { o: FeedOptions; n: FeedNeeds }) {
  const { o, n } = props;
  const items = feedItems(o, n);
  const order = () => n.order();
  const list = createMemo(() => {
    const only = n.only();
    const keep = n.keep() ?? (() => true);
    return sorted(items(), order()).filter((t) => (only !== "media" || (t.typed?.kind === "message" && t.typed.image !== null)) && keep(t));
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
    <Show when={n.shown() !== null}>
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
