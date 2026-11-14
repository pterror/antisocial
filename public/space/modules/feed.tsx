/** What the space holds, as a list, and one item opened on its own. */
import type { JSX } from "preact";
import { useLayoutEffect, useRef, useState } from "preact/hooks";
import { messages, when, type Thing } from "../../things.ts";
import { useCommand, type Provide } from "../../use-command.ts";
import { Closed, Empty, owner, Show } from "../../common.tsx";
import { opt, options, type Obj } from "../options.ts";
import { useRead } from "../read.ts";
import { sorted } from "../order.ts";
import { Windowed, type WindowedMotion } from "../windowed.tsx";

type Order = "newest" | "oldest" | "hot" | "top";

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
}

export const feedOptions = options({
  source: opt.choice(["items", "followed", "held"] as const, "items"),
  kinds: opt.texts(["message"]),
  order: opt.choice(["newest", "oldest", "hot", "top"] as const, "newest"),
  group: opt.bool(false),
  keys: opt.bool(false),
  empty: opt.text("Nothing here yet."),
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
  /** Up to `n` item ids in `container` after the cursor `after` (from the newest when none), and the cursor of the page after. */
  page: (container: string, after: string | undefined, n: number) => Promise<{ ids: readonly string[]; next: string | undefined }>;
  things: (ids: readonly string[], depth: number) => Promise<Thing[]>;
  provide: Provide;
  go: (url: string) => void;
  /** The viewer's own posts and follows containers. */
  mine: () => { posts: string | null; follows: string | null };
  shown: () => Thing | null;
  focus: () => string | null;
  order: () => Order;
  /** What the like key does to the selected item, if anything. */
  like: ((item: Thing) => void) | null;
  linkTo: (item: string) => string;
  up: () => string;
  /** Only items of a kind of content (`media`: with an image), or all. */
  only: () => string | null;
  drawItem: (item: Thing, depth: number) => JSX.Element;
  /** Motion for the list: a windowed one's facets, and settling one drawn whole after each render. */
  motion: WindowedMotion & { settle: (list: HTMLElement) => void };
}

export function feed(o: FeedOptions, n: FeedNeeds) {
  return { draw: () => <Feed o={o} n={n} /> };
}

/** Items of a kind the feed shows, held and readable. */
const shownOf = (list: Thing[], kinds: string[]) => list.filter((t) => t.held && (kinds.includes(t.kind ?? "") || (t.kind === "message" && kinds.includes("message"))));

/** A container's own items in time order are windowed; ranked orders and merged feeds are drawn whole. */
function Feed(props: { o: FeedOptions; n: FeedNeeds }) {
  const { o, n } = props;
  const order = n.order();
  const shown = n.shown();
  const focus = n.focus();
  if (focus !== null) return <Focused n={n} id={focus} />;
  if (shown !== null && o.source === "items" && (order === "newest" || order === "oldest") && n.only() === null) {
    return <Windowed changes={n.changes} page={n.page} things={n.things} provide={n.provide} go={n.go} container={shown.id} fromEnd={order === "oldest"} label="Items" group={o.group} keys={o.keys} like={n.like} linkTo={n.linkTo} drawItem={n.drawItem} motion={n.motion} />;
  }
  return <WholeFeed o={o} n={n} order={order} />;
}

function useFeedItems(o: FeedOptions, n: FeedNeeds): Thing[] {
  const { posts, follows } = n.mine();
  const container = n.shown()?.id ?? null;
  const followed = useRead(n.changes, n.followed, o.source === "followed" && follows !== null ? [follows, 50, 2] : null);
  const own = useRead(n.changes, n.items, o.source === "followed" && posts !== null ? [posts, 2] : null);
  const held = useRead(n.changes, n.held, o.source === "held" ? [o.kinds[0] ?? "", 2] : null);
  const inside = useRead(n.changes, n.items, o.source === "items" && container !== null ? [container, 2] : null);
  const ready = (l: typeof held) => (l.state === "ready" ? l.value : []);
  if (o.source === "followed") return shownOf([...ready(followed), ...ready(own)], ["message"]);
  if (o.source === "held") return shownOf(ready(held).flatMap(messages), ["message"]);
  return shownOf(ready(inside), o.kinds);
}

function WholeFeed(props: { o: FeedOptions; n: FeedNeeds; order: Order }) {
  const { o, n, order } = props;
  const only = n.only();
  const list = sorted(useFeedItems(o, n), order).filter((t) => only !== "media" || (t.typed?.kind === "message" && t.typed.image !== null));
  const [sel, setSel] = useState(-1);
  const listRef = useRef<HTMLOListElement>(null);
  useLayoutEffect(() => {
    if (listRef.current) n.motion.settle(listRef.current);
  });
  const selected = () => list[sel];
  const keyed = () => o.keys;
  useCommand(n.provide, "feed.next", () => { setSel((i) => Math.min(list.length - 1, i + 1)); }, keyed);
  useCommand(n.provide, "feed.previous", () => { setSel((i) => Math.max(0, i - 1)); }, keyed);
  useCommand(n.provide, "feed.like", () => {
    const p = selected();
    if (p) n.like?.(p);
  }, () => o.keys && n.like !== null && selected() !== undefined);
  useCommand(n.provide, "feed.reply", () => {
    const p = selected();
    if (p) n.go(n.linkTo(p.id));
  }, () => o.keys && selected() !== undefined);
  if (n.shown() === null) return null;
  if (list.length === 0) return <Empty>{o.empty}</Empty>;
  return (
    <ol ref={listRef} class="items" role="feed" aria-label="Items" data-order={order} data-from={order === "oldest" ? "end" : undefined}>
      {list.map((t, i) => {
        const prev = list[i - 1];
        const grouped = o.group && prev !== undefined && owner(prev).id === owner(t).id && Math.abs(when(t) - when(prev)) < 5 * 60 * 1000;
        const dayStart = prev === undefined || new Date(when(t)).toDateString() !== new Date(when(prev)).toDateString();
        return (
          <li key={t.id} data-key={t.id} data-state={i === sel ? "selected" : undefined} data-grouped={grouped ? "" : undefined} data-day-start={dayStart ? "" : undefined} aria-setsize={list.length} aria-posinset={i + 1}>
            {n.drawItem(t, 0)}
          </li>
        );
      })}
    </ol>
  );
}

/** One item opened on its own: its parts, its replies in full, and a way back. */
function Focused(props: { n: FeedNeeds; id: string }) {
  const t = useRead(props.n.changes, props.n.thing, [props.id, 3]);
  return (
    <div class="focused">
      <a class="up" href={props.n.up()} rel="up">
        Back
      </a>
      <Show load={t}>{(item) => (item.held ? props.n.drawItem(item, 0) : <Closed what="post" />)}</Show>
    </div>
  );
}
