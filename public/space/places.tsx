/** Modules about the space itself: moving between spaces, what it's called, who's in it, writing into it. */
import { useEffect, useState } from "preact/hooks";
import type { ModuleEntry } from "../../src/composition.ts";
import { say } from "../../src/inputs.ts";
import { act, beingsIn, messages, textOf, titleOf, useProjection, useThing, when, type Thing } from "../api.ts";
import { useCommand } from "../commands.ts";
import { Avatar, Empty, handle, href, owner, Show, Time } from "../common.tsx";
import { go } from "../urls.ts";
import type { Ctx, ModuleDef } from "./ctx.ts";
import { Writer } from "./writer.tsx";

type E<K extends ModuleEntry["module"]> = Extract<ModuleEntry, { module: K }>;

/** Who a conversation is with, in words: everyone it's shared with but me. */
export function peopleIn(t: Thing, me: string): string {
  const others = beingsIn(t).filter((b) => b.id !== me && !b.name.includes("(not here)"));
  return others.map((b) => b.name).join(", ") || "Just you";
}

const nameIn = (t: Thing, me: string) => (titleOf(t) === "" || t.kind === "place.chat" ? peopleIn(t, me) : titleOf(t));

function Spaces(props: { ctx: Ctx; o: E<"spaces"> }) {
  const { ctx, o } = props;
  const held = useProjection(ctx.s, "held", { kind: o.kinds[0] ?? "" }, 0);
  return (
    <nav class="spaces" aria-label={o.label}>
      <ul>
        {o.home !== null && (
          <li>
            <a class="spaces-item" data-home href={ctx.links.space(o.home)} aria-current={ctx.space.id === ctx.me.id ? "page" : undefined} title="Home">
              <span class="spaces-glyph" aria-hidden="true" />
              <span class="spaces-name">Home</span>
            </a>
          </li>
        )}
        <Show load={held}>
          {(v) => (
            <>
              {v.things.map((t) => (
                <li key={t.id}>
                  <a class="spaces-item" href={ctx.links.space(t.id)} aria-current={t.id === ctx.space.id ? "page" : undefined} title={titleOf(t)}>
                    <Avatar id={t.id} name={titleOf(t)} size={44} />
                    <span class="spaces-name">{titleOf(t)}</span>
                  </a>
                </li>
              ))}
            </>
          )}
        </Show>
      </ul>
    </nav>
  );
}

function useChannels(ctx: Omit<Ctx, "target" | "Item">, o: E<"channels">): Thing[] {
  const held = useProjection(ctx.s, "held", o.from === "held" ? { kind: o.kind } : null, 2);
  if (o.from === "held") return held.state === "ready" ? held.value.things.filter((t) => t.held) : [];
  return (ctx.space.contains ?? []).filter((c) => c.kind === o.kind);
}

function Channels(props: { ctx: Ctx; o: E<"channels"> }) {
  const { ctx, o } = props;
  const list = useChannels(ctx, o);
  const at = list.findIndex((c) => c.id === ctx.target?.id);
  const step = (by: number) => {
    const next = list[(at + by + list.length) % list.length];
    if (next) go(ctx.links.sub(next.id));
  };
  useCommand("chat.nextChannel", () => { step(1); }, () => list.length > 1);
  useCommand("chat.previousChannel", () => { step(-1); }, () => list.length > 1);
  return (
    <nav class="channels" aria-label={o.label}>
      <h2 class="channels-label">{o.label}</h2>
      <ul>
        {list.map((c) => (
          <li key={c.id}>
            <a class="channel" data-kind={c.kind} href={ctx.links.sub(c.id)} aria-current={c.id === ctx.target?.id ? "page" : undefined}>
              {c.kind === "place.chat" && <Avatar id={c.id} name={nameIn(c, ctx.s.as)} size={24} />}
              <span class="channel-name">{nameIn(c, ctx.s.as)}</span>
            </a>
          </li>
        ))}
      </ul>
    </nav>
  );
}

/** The first channel unless the route chose one. */
function channelTarget(ctx: Omit<Ctx, "target" | "Item">, o: E<"channels">): string | null {
  if (ctx.sub !== null) return ctx.sub;
  if (o.from === "held") return null;
  return (ctx.space.contains ?? []).find((c) => c.kind === o.kind)?.id ?? null;
}

function Title(props: { ctx: Ctx }) {
  const t = props.ctx.target;
  if (t === null) return null;
  const topic = t.typed?.kind === "place" ? t.typed.topic : "";
  return (
    <header class="title">
      <h1 class="title-name" data-kind={t.kind}>
        {nameIn(t, props.ctx.s.as)}
      </h1>
      {topic !== "" && <p class="title-topic">{topic}</p>}
    </header>
  );
}

function Profile(props: { ctx: Ctx }) {
  const b = props.ctx.space;
  if (b.typed?.kind !== "being") return null;
  const typed = b.typed;
  return (
    <header class="profile">
      <div class="profile-banner" />
      <Avatar id={b.id} name={typed.name} size={88} />
      <h1 class="profile-name">{typed.name}</h1>
      <p class="profile-handle">{handle({ id: b.id, handle: typed.handle })}</p>
      {typed.bio !== "" && <p class="profile-bio">{typed.bio}</p>}
      {(b.linkedTo ?? []).length > 0 && <p class="profile-linked">You can see this is also {(b.linkedTo ?? []).map((l) => l.name).join(", ")}.</p>}
      {b.id !== props.ctx.s.as && typed.posts !== null && props.ctx.me.follows !== null && <Follow ctx={props.ctx} follows={props.ctx.me.follows} posts={typed.posts} />}
    </header>
  );
}

function Follow(props: { ctx: Ctx; follows: string; posts: string }) {
  const f = useThing(props.ctx.s, props.follows, 2);
  const following = f.state === "ready" && (f.value.relations ?? []).some((r) => r.rel === "follows" && r.to.id === props.posts);
  const s = props.ctx.s;
  return (
    <button
      type="button"
      class="profile-follow"
      aria-pressed={following}
      onClick={() => void act(s, { do: following ? "unrelate" : "relate", scope: props.follows, rel: "follows", to: props.posts }).then(() => (following ? undefined : act(s, { do: "fetch", scope: props.posts })))}
    >
      {following ? "Following" : "Follow"}
    </button>
  );
}

function Members(props: { ctx: Ctx; o: E<"members"> }) {
  const holders = beingsIn(props.ctx.space);
  const groups: [string, typeof holders][] = [
    ...props.o.roles.map((r): [string, typeof holders] => [r, holders.filter((h) => h.roles.includes(r))]),
    ["member", holders.filter((h) => !h.roles.some((r) => props.o.roles.includes(r)))],
  ];
  return (
    <aside class="members" aria-label="Members">
      {groups.map(([role, list]) =>
        list.length === 0 ? null : (
          <section key={role} class="members-group" data-role={role}>
            <h2 class="members-label">
              {role === "mod" ? "Moderators" : role === "member" ? "Members" : role} <span class="members-count">{list.length}</span>
            </h2>
            <ul>
              {list.map((m) => (
                <li key={m.id}>
                  <a class="member" href={href("profile", m.id)}>
                    <Avatar id={m.id} name={m.name} size={28} />
                    <span class="member-name">{m.name}</span>
                  </a>
                </li>
              ))}
            </ul>
          </section>
        ),
      )}
    </aside>
  );
}

/** The thread module's panel: an item's replies beside the list, with their own writing. */
function ThreadPanel(props: { ctx: Ctx }) {
  const { ctx } = props;
  const t = useThing(ctx.s, ctx.panel, 2);
  const [text, setText] = useState("");
  useCommand("panel.close", () => { ctx.setPanel(null); }, () => ctx.panel !== null);
  if (ctx.panel === null || ctx.entry("thread")?.show !== "panel") return null;
  const send = async (on: string) => {
    if (text.trim() === "") return;
    const out = await act(ctx.s, say(on, text.trim(), ctx.space.typed?.kind === "place" ? { openTo: ctx.space.id } : {}));
    if (out.ok) setText("");
  };
  return (
    <aside class="thread-panel" aria-label="Thread">
      <header class="thread-panel-head">
        <h2>Thread</h2>
        <button type="button" class="close" aria-label="Close thread" onClick={() => { ctx.setPanel(null); }} />
      </header>
      <Show load={t}>
        {(root) => (
          <>
            <ctx.Item item={root} depth={1} />
            <ol class="items" data-depth="1">
              {messages(root).map((m) => (
                <li key={m.id}>
                  <ctx.Item item={m} depth={1} />
                </li>
              ))}
            </ol>
            <Writer label="Reply…" value={text} onChange={setText} onSend={() => void send(root.id)} enter="submit" submit="Send" />
          </>
        )}
      </Show>
    </aside>
  );
}

function About(props: { ctx: Ctx }) {
  const t = props.ctx.space;
  return (
    <aside class="about" aria-label="About">
      <h2>About this community</h2>
      {t.typed?.kind === "place" && t.typed.topic !== "" && <p>{t.typed.topic}</p>}
      <p class="about-count">{messages(t).length} posts</p>
    </aside>
  );
}

const STORY_MS = 5000;

function Stories(props: { ctx: Ctx; o: E<"stories"> }) {
  const held = useProjection(props.ctx.s, "held", { kind: props.o.kind }, 1);
  const [open, setOpen] = useState<Thing[] | null>(null);
  return (
    <section class="stories" aria-label="Stories">
      <Show load={held}>
        {(v) => (
          <ul>
            {v.things
              .filter((t) => t.held && messages(t).length > 0)
              .map((t) => (
                <li key={t.id}>
                  <button type="button" class="story" data-story={owner(t).name} onClick={() => { setOpen(messages(t)); }}>
                    <Avatar id={owner(t).id} name={owner(t).name} size={58} />
                    <span class="story-name">{owner(t).name}</span>
                  </button>
                </li>
              ))}
          </ul>
        )}
      </Show>
      {open !== null && <StoryViewer list={open} onClose={() => { setOpen(null); }} />}
    </section>
  );
}

function StoryViewer(props: { list: Thing[]; onClose: () => void }) {
  const [i, setI] = useState(0);
  const story = props.list[i];
  const next = () => {
    if (i + 1 < props.list.length) setI(i + 1);
    else props.onClose();
  };
  useEffect(() => {
    const t = setTimeout(next, STORY_MS);
    return () => {
      clearTimeout(t);
    };
  });
  useCommand("panel.close", props.onClose);
  useCommand("viewer.next", next);
  useCommand("viewer.previous", () => { setI(Math.max(0, i - 1)); });
  if (story === undefined) return null;
  return (
    <dialog open class="story-viewer" aria-label={`Story from ${owner(story).name}`} onClick={props.onClose}>
      <article class="story-card" onClick={(e) => { e.stopPropagation(); }}>
        <ol class="story-progress" aria-label={`${String(i + 1)} of ${String(props.list.length)}`}>
          {props.list.map((s, j) => (
            <li key={s.id} data-state={j < i ? "done" : j === i ? "playing" : "waiting"} />
          ))}
        </ol>
        <header class="byline">
          <Avatar id={owner(story).id} name={owner(story).name} size={32} />
          <span class="byline-name">{owner(story).name}</span>
          <span class="byline-time">
            <Time at={when(story)} as="ago" />
          </span>
        </header>
        <p class="story-text">{textOf(story)}</p>
        <button type="button" class="close" aria-label="Close story" onClick={props.onClose} />
      </article>
    </dialog>
  );
}

function Composer(props: { ctx: Ctx; o: E<"composer"> }) {
  const { ctx, o } = props;
  const [text, setText] = useState("");
  const [title, setTitle] = useState("");
  const [focusKey, setFocusKey] = useState(0);
  const into = ctx.entry("feed")?.source === "followed" ? ctx.me.posts : (ctx.target?.id ?? null);
  const keyed = ctx.entry("feed")?.keys === true;
  useCommand("feed.compose", () => { setFocusKey((n) => n + 1); }, () => keyed && into !== null);
  if (into === null || ctx.focus !== null) return null;
  // A post in someone's own posts is open to their readers; in a shared place, to its writers.
  const own = into === ctx.me.posts;
  const send = async () => {
    const out = await act(ctx.s, say(into, text.trim(), { openTo: own ? into : (ctx.space.typed?.kind === "place" ? ctx.space.id : into), ...(own ? { writers: [`read@${into}`] } : {}), ...(o.title ? { props: { title: title.trim() } } : {}) }));
    if (out.ok) {
      setText("");
      setTitle("");
    }
  };
  const label = o.label;
  return (
    <Writer label={label} value={text} onChange={setText} onSend={() => void send()} enter={o.enter} submit={o.enter === "submit" ? "Send" : "Post"} limit={o.limit} title={o.title ? { value: title, onChange: setTitle } : null} focusKey={focusKey} />
  );
}

export const placeModules = {
  spaces: { space: [{ region: "nav", Part: Spaces }] },
  channels: { space: [{ region: "nav", Part: Channels }], target: channelTarget },
  title: { space: [{ region: "header", Part: Title }] },
  profile: { space: [{ region: "header", Part: Profile }], target: (ctx) => (ctx.space.typed?.kind === "being" ? ctx.space.typed.posts : null) },
  members: { space: [{ region: "aside", Part: Members }] },
  about: { space: [{ region: "aside", Part: About }] },
  stories: { space: [{ region: "lead", Part: Stories }] },
  composer: { space: [{ region: "lead", Part: Composer }] },
} satisfies { [K in "spaces" | "channels" | "title" | "profile" | "members" | "about" | "stories" | "composer"]: ModuleDef<E<K>> };

/** The `thread` module's space part, beside the list, for when it opens replies there. */
export const threadPanel = { region: "aside" as const, Part: ThreadPanel };

export { Empty };
