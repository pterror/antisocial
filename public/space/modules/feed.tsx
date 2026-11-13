/** What the space holds, as a list, and one item opened on its own. */
import type { JSX } from "preact";
import { useState } from "preact/hooks";
import { messages, useProjection, useThing, when, type Session, type Thing } from "../../api.ts";
import { useCommand } from "../../commands.ts";
import { Closed, Empty, owner, Show } from "../../common.tsx";
import { go } from "../../urls.ts";
import { get, type Obj } from "../options.ts";
import { sorted } from "../order.ts";
import { Windowed } from "../windowed.tsx";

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

export const decodeFeed = (o: Obj): FeedOptions => ({
  source: get.oneOf(o, "source", ["items", "followed", "held"] as const, "items"),
  kinds: get.strs(o, "kinds", ["message"]),
  order: get.oneOf(o, "order", ["newest", "oldest", "hot", "top"] as const, "newest"),
  group: get.bool(o, "group", false),
  keys: get.bool(o, "keys", false),
  empty: get.str(o, "empty", "Nothing here yet."),
});

export interface FeedNeeds {
  s: Session;
  /** The viewer's own posts and follows containers. */
  mine: () => { posts: string | null; follows: string | null };
  shown: () => Thing | null;
  focus: () => string | null;
  order: () => Order;
  /** What the like key does to the selected item, if anything. */
  like: ((item: Thing) => void) | null;
  linkTo: (item: string) => string;
  up: () => string;
  drawItem: (item: Thing, depth: number) => JSX.Element;
}

export function feed(o: FeedOptions, n: FeedNeeds) {
  return { space: [{ region: "items" as const, draw: () => <Feed o={o} n={n} /> }] };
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
  if (shown !== null && o.source === "items" && (order === "newest" || order === "oldest")) {
    return <Windowed s={n.s} container={shown.id} fromEnd={order === "oldest"} label="Items" group={o.group} keys={o.keys} like={n.like} linkTo={n.linkTo} drawItem={n.drawItem} />;
  }
  return <WholeFeed o={o} n={n} order={order} />;
}

function useFeedItems(o: FeedOptions, n: FeedNeeds): Thing[] {
  const { posts, follows } = n.mine();
  const container = n.shown()?.id ?? null;
  const followed = useProjection(n.s, "feed", o.source === "followed" && follows !== null ? { scope: follows, rel: "follows", n: 50 } : null, 2);
  const own = useProjection(n.s, "items", o.source === "followed" && posts !== null ? { scope: posts } : null, 2);
  const held = useProjection(n.s, "held", o.source === "held" ? { kind: o.kinds[0] ?? "" } : null, 2);
  const inside = useProjection(n.s, "items", o.source === "items" && container !== null ? { scope: container } : null, 2);
  const ready = (l: typeof held) => (l.state === "ready" ? l.value.things : []);
  if (o.source === "followed") return shownOf([...ready(followed), ...ready(own)], ["message"]);
  if (o.source === "held") return shownOf(ready(held).flatMap(messages), ["message"]);
  return shownOf(ready(inside), o.kinds);
}

function WholeFeed(props: { o: FeedOptions; n: FeedNeeds; order: Order }) {
  const { o, n, order } = props;
  const list = sorted(useFeedItems(o, n), order);
  const [sel, setSel] = useState(-1);
  const selected = () => list[sel];
  const keyed = () => o.keys;
  useCommand("feed.next", () => { setSel((i) => Math.min(list.length - 1, i + 1)); }, keyed);
  useCommand("feed.previous", () => { setSel((i) => Math.max(0, i - 1)); }, keyed);
  useCommand("feed.like", () => {
    const p = selected();
    if (p) n.like?.(p);
  }, () => o.keys && n.like !== null && selected() !== undefined);
  useCommand("feed.reply", () => {
    const p = selected();
    if (p) go(n.linkTo(p.id));
  }, () => o.keys && selected() !== undefined);
  if (n.shown() === null) return null;
  if (list.length === 0) return <Empty>{o.empty}</Empty>;
  return (
    <ol class="items" role="feed" aria-label="Items" data-order={order}>
      {list.map((t, i) => {
        const prev = list[i - 1];
        const grouped = o.group && prev !== undefined && owner(prev).id === owner(t).id && Math.abs(when(t) - when(prev)) < 5 * 60 * 1000;
        return (
          <li key={t.id} data-state={i === sel ? "selected" : undefined} data-grouped={grouped ? "" : undefined} aria-setsize={list.length} aria-posinset={i + 1}>
            {n.drawItem(t, 0)}
          </li>
        );
      })}
    </ol>
  );
}

/** One item opened on its own: its parts, its replies in full, and a way back. */
function Focused(props: { n: FeedNeeds; id: string }) {
  const t = useThing(props.n.s, props.id, 3);
  return (
    <div class="focused">
      <a class="up" href={props.n.up()} rel="up">
        Back
      </a>
      <Show load={t}>{(item) => (item.held ? props.n.drawItem(item, 0) : <Closed what="post" />)}</Show>
    </div>
  );
}
