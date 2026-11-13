/** Modules about the items a space holds: the list, and the parts drawn in each item. */
import { useState } from "preact/hooks";
import type { ModuleEntry, Order } from "../../src/composition.ts";
import { mark, say } from "../../src/inputs.ts";
import { act, marked, messages, mine, paths, textOf, useProjection, useThing, when, type Thing } from "../api.ts";
import { useCommand } from "../commands.ts";
import { Avatar, Closed, Empty, handle, href, owner, Show, Time } from "../common.tsx";
import { Markdown } from "../text/reader.tsx";
import { go } from "../urls.ts";
import { Embed } from "./embed.tsx";
import { Writer } from "./writer.tsx";
import { Windowed } from "./windowed.tsx";
import type { Ctx, ModuleDef } from "./ctx.ts";

type E<K extends ModuleEntry["module"]> = Extract<ModuleEntry, { module: K }>;

const score = (t: Thing): number => marked(t, "vote").sum;

/** Score decayed by age, so newer posts with some votes rise above old ones with a few more. */
function hot(t: Thing): number {
  const hours = (Date.now() - when(t)) / 3_600_000;
  return (score(t) + 1) / Math.pow(hours + 2, 1.5);
}

export function sorted(list: Thing[], by: Order): Thing[] {
  const key = by === "newest" || by === "oldest" ? when : by === "top" ? score : hot;
  const out = [...list].sort((a, b) => key(b) - key(a));
  return by === "oldest" ? out.reverse() : out;
}

/** Items of a kind the feed shows, held and readable. */
const shown = (list: Thing[], kinds: string[]) => list.filter((t) => t.held && (kinds.includes(t.kind ?? "") || (t.kind === "message" && kinds.includes("message"))));

function useFeedItems(ctx: Ctx, o: E<"feed">): Thing[] {
  const container = ctx.target?.id ?? ctx.space.id;
  const followed = useProjection(ctx.s, "feed", o.source === "followed" && ctx.me.follows !== null ? { scope: ctx.me.follows, rel: "follows", n: 50 } : null, 2);
  const own = useProjection(ctx.s, "items", o.source === "followed" && ctx.me.posts !== null ? { scope: ctx.me.posts } : null, 2);
  const held = useProjection(ctx.s, "held", o.source === "held" ? { kind: o.kinds[0] ?? "" } : null, 2);
  const inside = useProjection(ctx.s, "items", o.source === "items" ? { scope: container } : null, 2);
  const ready = (l: typeof held) => (l.state === "ready" ? l.value.things : []);
  if (o.source === "followed") return shown([...ready(followed), ...ready(own)], ["message"]);
  if (o.source === "held") return shown(ready(held).flatMap(messages), ["message"]);
  return shown(ready(inside), o.kinds);
}

/** A container's own items in time order are windowed; ranked orders and merged feeds are drawn whole. */
function Feed(props: { ctx: Ctx; o: E<"feed"> }) {
  const order = props.ctx.entry("sort") === undefined ? props.o.order : props.ctx.order;
  if (props.ctx.focus === null && props.ctx.target !== null && props.o.source === "items" && (order === "newest" || order === "oldest")) {
    return <Windowed ctx={props.ctx} container={props.ctx.target.id} fromEnd={order === "oldest"} label="Items" />;
  }
  return <WholeFeed {...props} />;
}

function WholeFeed(props: { ctx: Ctx; o: E<"feed"> }) {
  const { ctx, o } = props;
  const all = useFeedItems(ctx, o);
  const list = sorted(all, ctx.entry("sort") === undefined ? o.order : ctx.order);
  const [sel, setSel] = useState(-1);
  const selected = () => list[sel];
  const keyed = () => o.keys;
  useCommand("feed.next", () => { setSel((i) => Math.min(list.length - 1, i + 1)); }, keyed);
  useCommand("feed.previous", () => { setSel((i) => Math.max(0, i - 1)); }, keyed);
  useCommand("feed.like", () => {
    const p = selected();
    if (p) void act(ctx.s, mark(p.id, "like", mine(p, "like") === 1 ? 0 : 1));
  }, () => o.keys && selected() !== undefined && ctx.entry("reactions")?.prop === "like");
  useCommand("feed.reply", () => {
    const p = selected();
    if (p) go(ctx.links.focus(p.id));
  }, () => o.keys && selected() !== undefined);
  if (ctx.focus !== null) return <Focused ctx={ctx} id={ctx.focus} />;
  if (ctx.target === null) return null;
  if (list.length === 0) return <Empty>{o.empty}</Empty>;
  return (
    <ol class="items" role="feed" aria-label="Items" data-order={ctx.entry("sort") === undefined ? o.order : ctx.order}>
      {list.map((t, i) => {
        const prev = list[i - 1];
        const grouped = o.group && prev !== undefined && owner(prev).id === owner(t).id && Math.abs(when(t) - when(prev)) < 5 * 60 * 1000;
        return (
          <li key={t.id} data-state={i === sel ? "selected" : undefined} data-grouped={grouped ? "" : undefined} aria-setsize={list.length} aria-posinset={i + 1}>
            <ctx.Item item={t} depth={0} />
          </li>
        );
      })}
    </ol>
  );
}

/** One item opened on its own: its parts, its replies in full, and a way back. */
function Focused(props: { ctx: Ctx; id: string }) {
  const t = useThing(props.ctx.s, props.id, 3);
  return (
    <div class="focused">
      <a class="up" href={props.ctx.links.up()} rel="up">
        Back
      </a>
      <Show load={t}>{(item) => (item.held ? <props.ctx.Item item={item} depth={0} /> : <Closed what="post" />)}</Show>
    </div>
  );
}

const sortLabel: Record<Order, string> = { hot: "Hot", newest: "New", oldest: "Old", top: "Top" };

function Sort(props: { ctx: Ctx; o: E<"sort"> }) {
  if (props.ctx.focus !== null) return null;
  return (
    <div class="sort" role="radiogroup" aria-label="Sort by">
      {props.o.choices.map((c) => (
        <button key={c} type="button" role="radio" class="sort-choice" aria-checked={props.ctx.order === c} onClick={() => { props.ctx.setOrder(c); }}>
          {sortLabel[c]}
        </button>
      ))}
    </div>
  );
}

function Byline(props: { ctx: Ctx; o: E<"byline">; item: Thing }) {
  const who = owner(props.item);
  const pinned = props.ctx.entry("pins") !== undefined && (props.ctx.target?.relations ?? []).some((r) => r.rel === "pins" && r.to.id === props.item.id);
  return (
    <header class="byline">
      <a class="byline-avatar" href={href("profile", who.id)} tabIndex={-1}>
        <Avatar id={who.id} name={who.name} />
      </a>
      <a class="byline-name" href={href("profile", who.id)}>
        {who.name}
      </a>
      {props.o.handle && <span class="byline-handle">{handle(who)}</span>}
      <a class="byline-time" href={props.ctx.links.focus(props.item.id)}>
        <Time at={when(props.item)} as={props.o.time} />
      </a>
      {pinned && <span class="pin">pinned</span>}
    </header>
  );
}

function Heading(props: { ctx: Ctx; item: Thing; depth: number }) {
  const title = props.item.typed?.kind === "message" ? props.item.typed.title : null;
  if (title === null || props.depth > 0) return null;
  return props.ctx.focus === props.item.id ? (
    <h2 class="heading">{title}</h2>
  ) : (
    <h3 class="heading">
      <a href={props.ctx.links.focus(props.item.id)}>{title}</a>
    </h3>
  );
}

/** An item's own words. Drawn for every item; it isn't a module because an item without its text isn't the item. */
export function Body(props: { ctx: Ctx; item: Thing }) {
  const text = textOf(props.item);
  if (text === "") return null;
  return <Markdown class="text" text={text} />;
}

function Reactions(props: { ctx: Ctx; o: E<"reactions">; item: Thing }) {
  const { ctx, o, item } = props;
  const [picking, setPicking] = useState(false);
  const counts = marked(item, o.prop);
  const my = mine(item, o.prop);
  const clear = typeof o.values[0] === "number" ? 0 : "";
  const toggle = (v: string | number) => void act(ctx.s, mark(item.id, o.prop, my === v ? clear : v));
  if (o.show === "score") {
    return (
      <div class="reactions" data-show="score" role="group" aria-label="Votes">
        {o.values.map((v) => (
          <button key={v} type="button" class="reaction" data-value={v} aria-pressed={my === v} aria-label={Number(v) > 0 ? "Upvote" : "Downvote"} onClick={() => { toggle(v); }} />
        ))}
        <output class="reactions-score">{counts.sum}</output>
      </div>
    );
  }
  // With a fixed set offered as buttons, values nobody chose are shown only on the picker.
  const chosen = Object.entries(counts.byValue).filter(([, n]) => n > 0);
  const single = o.values.length === 1 ? o.values[0] : undefined;
  if (single !== undefined) {
    const n = counts.byValue[String(single)] ?? 0;
    return (
      <div class="reactions" data-show="count">
        <button type="button" class="reaction" data-value={single} data-prop={o.prop} aria-pressed={my === single} aria-label={o.prop} onClick={() => { toggle(single); }}>
          <span class="reaction-count">{n > 0 ? n : ""}</span>
        </button>
      </div>
    );
  }
  return (
    <div class="reactions" data-show="count">
      {chosen.map(([v, n]) => (
        <button key={v} type="button" class="reaction" data-value={v} aria-pressed={my === v} onClick={() => { toggle(v); }}>
          <span class="reaction-value">{v}</span> <span class="reaction-count">{n}</span>
        </button>
      ))}
      {o.open && (
        <span class="reaction-add">
          <button type="button" class="reaction-open" aria-expanded={picking} aria-label="Add reaction" onClick={() => { setPicking(!picking); }} />
          {picking && (
            <span class="reaction-picker" role="menu">
              {o.values.map((v) => (
                <button key={v} type="button" role="menuitem" onClick={() => { setPicking(false); toggle(v); }}>
                  {v}
                </button>
              ))}
            </span>
          )}
        </span>
      )}
    </div>
  );
}

function Replies(props: { ctx: Ctx; o: E<"thread">; item: Thing; depth: number }) {
  const { ctx, o, item, depth } = props;
  const replies = sorted(messages(item), ctx.entry("sort") !== undefined ? "top" : "oldest");
  const [open, setOpen] = useState(true);
  const [replying, setReplying] = useState(false);
  // Replies are opened to the space's writers where the space is a place people write in; elsewhere only to the item's own.
  const into = ctx.space.typed?.kind === "place" ? ctx.space.id : null;
  if (o.show === "count" && ctx.focus === null) {
    return (
      <a class="thread-link" href={ctx.links.focus(item.id)} aria-label={`${String(replies.length)} replies`}>
        <span class="thread-count">{replies.length > 0 ? replies.length : ""}</span>
      </a>
    );
  }
  if (o.show === "panel") {
    if (depth > 0 || ctx.panel === item.id) return null;
    return (
      <button type="button" class="thread-link" data-thread={item.id} data-count={replies.length} aria-label={replies.length === 0 ? "Reply in thread" : undefined} onClick={() => { ctx.setPanel(item.id); }}>
        <span class="thread-count">{replies.length > 0 ? `${String(replies.length)} ${replies.length === 1 ? "reply" : "replies"}` : ""}</span>
      </button>
    );
  }
  // The item replied to has its field open; replies deeper down open theirs on asking.
  return (
    <section class="replies" aria-label="Replies">
      {depth > 0 && replies.length > 0 && <button type="button" class="replies-toggle" aria-expanded={open} aria-label={open ? "Collapse" : "Expand"} onClick={() => { setOpen(!open); }} />}
      {depth > 0 && depth < o.depth && (
        <button type="button" class="reply-open" aria-expanded={replying} onClick={() => { setReplying(!replying); }}>
          Reply
        </button>
      )}
      {(depth === 0 || replying) && depth < o.depth && <ReplyBox ctx={ctx} on={item.id} openTo={into} onDone={() => { setReplying(false); }} autofocus={depth > 0} />}
      {open && depth < o.depth && replies.length > 0 && (
        <ol class="items" data-depth={depth + 1}>
          {replies.map((c) => (
            <li key={c.id}>
              <ReplyLoader ctx={ctx} id={c.id} depth={depth + 1} />
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}

/** Each reply loads its own replies, so a deep thread costs what's open on screen. */
function ReplyLoader(props: { ctx: Ctx; id: string; depth: number }) {
  const t = useThing(props.ctx.s, props.id, 2);
  return <Show load={t}>{(c) => (c.held ? <props.ctx.Item item={c} depth={props.depth} /> : null)}</Show>;
}

/** Replying is the composer module's writing, aimed at an item; it exists only where `thread` does. */
function ReplyBox(props: { ctx: Ctx; on: string; openTo: string | null; onDone: () => void; autofocus: boolean }) {
  const [text, setText] = useState("");
  const composer = props.ctx.entry("composer");
  const send = async () => {
    if (text.trim() === "") return;
    const out = await act(props.ctx.s, say(props.on, text.trim(), props.openTo === null ? {} : { openTo: props.openTo }));
    if (out.ok) {
      setText("");
      props.onDone();
    }
  };
  return <Writer label="Reply" value={text} onChange={setText} onSend={() => void send()} enter={composer?.enter ?? "newline"} submit="Reply" autofocus={props.autofocus} />;
}


function Repost(props: { ctx: Ctx; o: E<"repost">; item: Thing }) {
  const { ctx, item } = props;
  const [menu, setMenu] = useState(false);
  const [quoting, setQuoting] = useState(false);
  const [text, setText] = useState("");
  const posts = ctx.me.posts;
  if (posts === null) return null;
  const repost = async (quote: string) => {
    const out = await act(ctx.s, say(posts, quote, { openTo: posts, writers: [`read@${posts}`], relations: [{ rel: "reposts", to: item.id }] }));
    setMenu(false);
    setQuoting(false);
    if (out.ok) setText("");
  };
  const n = item.refs?.reposts ?? 0;
  return (
    <span class="repost">
      <button type="button" class="repost-open" aria-haspopup="menu" aria-expanded={menu} aria-label="Repost" onClick={() => { setMenu(!menu); }}>
        <span class="repost-count">{n > 0 ? n : ""}</span>
      </button>
      {menu && (
        <span class="repost-menu" role="menu">
          <button type="button" role="menuitem" onClick={() => void repost("")}>
            Repost
          </button>
          {props.o.quote && (
            <button type="button" role="menuitem" onClick={() => { setQuoting(true); setMenu(false); }}>
              Quote
            </button>
          )}
        </span>
      )}
      {quoting && <Writer label="Add a comment" value={text} onChange={setText} onSend={() => void repost(text)} enter="newline" submit="Quote" autofocus />}
    </span>
  );
}

/** What an item reposts, drawn inside it. A repost with no words of its own is drawn as what it reposts. */
function Reposted(props: { ctx: Ctx; item: Thing; depth: number }) {
  const of = props.item.relations?.find((r) => r.rel === "reposts")?.to.id;
  const t = useThing(props.ctx.s, of ?? null, 2);
  if (of === undefined || props.depth > 1) return null;
  return (
    <div class="quoted" data-bare={textOf(props.item) === "" ? "" : undefined}>
      {textOf(props.item) === "" && <p class="reposted-by">{owner(props.item).name} reposted</p>}
      <Show load={t}>{(q) => (q.held ? <props.ctx.Item item={q} depth={props.depth + 1} /> : <Closed what="post" />)}</Show>
    </div>
  );
}

function Media(props: { ctx: Ctx; item: Thing }) {
  const image = props.item.typed?.kind === "message" ? props.item.typed.image : null;
  if (image === null) return null;
  const liked = props.ctx.entry("reactions");
  return (
    <img
      class="media-image"
      src={paths.blob(props.ctx.s, props.item.id, "image")}
      alt={textOf(props.item)}
      onDblClick={() => {
        if (liked?.values.length === 1 && liked.values[0] !== undefined) void act(props.ctx.s, mark(props.item.id, liked.prop, liked.values[0]));
      }}
    />
  );
}

function Embeds(props: { ctx: Ctx; item: Thing }) {
  const embeds = (props.item.contains ?? []).filter((c) => c.typed?.kind !== "message" && c.typed?.kind !== "mark");
  if (embeds.length === 0) return null;
  return (
    <div class="embeds">
      {embeds.map((e) => (
        <Embed key={e.id} s={props.ctx.s} t={e} />
      ))}
    </div>
  );
}

export const itemModules = {
  feed: { space: [{ region: "items", Part: Feed }] },
  sort: { space: [{ region: "lead", Part: Sort }] },
  byline: { item: [{ region: "head", Part: Byline }] },
  heading: { item: [{ region: "head", Part: Heading }] },
  reactions: { item: [{ region: "foot", Part: Reactions }] },
  thread: { item: [{ region: "foot", Part: Replies }] },
  repost: { item: [{ region: "foot", Part: Repost }, { region: "body", Part: Reposted }] },
  pins: {},
  media: { item: [{ region: "body", Part: Media }] },
  embeds: { item: [{ region: "body", Part: Embeds }] },
} satisfies { [K in "feed" | "sort" | "byline" | "heading" | "reactions" | "thread" | "repost" | "pins" | "media" | "embeds"]: ModuleDef<E<K>> };

