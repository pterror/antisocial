/** A microblog: home timeline, compose, threads, reposts and quotes, likes. */
import { useTitle } from "../title.ts";
import { go } from "../urls.ts";
import { useState } from "preact/hooks";
import { mark, say } from "../../src/inputs.ts";
import { act, marked, mine, textOf, timeAgo, useProjection, useThing, type Session, type Thing, when } from "../api.ts";
import { Avatar, Closed, handle, href, owner, Show, useName } from "../common.tsx";
import { useCommand } from "../commands.ts";
import { Editor } from "../text/editor.tsx";
import { Markdown } from "../text/reader.tsx";

const LIMIT = 280;

interface Me {
  posts: string | null;
  follows: string | null;
}

function useMe(s: Session): Me {
  const t = useThing(s, s.as, 0);
  if (t.state !== "ready" || t.value.typed?.kind !== "being") return { posts: null, follows: null };
  return { posts: t.value.typed.posts, follows: t.value.typed.follows };
}

function Compose(props: { s: Session; placeholder: string; onSend: (text: string) => Promise<boolean>; autofocus?: boolean; focusKey?: number; label?: string }) {
  const [text, setText] = useState("");
  const name = useName(props.s, props.s.as);
  const send = async () => {
    if (text.trim() === "" || text.length > LIMIT) return;
    if (await props.onSend(text)) setText("");
  };
  const left = LIMIT - text.length;
  return (
    <div class="compose">
      <Avatar id={props.s.as} name={name} />
      <div class="compose-body">
        <Editor name="compose" label={props.placeholder} value={text} onChange={setText} onSubmit={() => void send()} autofocus={props.autofocus === true} focusKey={props.focusKey ?? 0} tools />
        <div class="compose-bar">
          <span class={left < 20 ? "count warn" : "count"}>{text.length > 0 ? left : ""}</span>
          <button class="primary" disabled={text.trim() === "" || left < 0} onClick={() => void send()}>
            {props.label ?? "Post"}
          </button>
        </div>
      </div>
    </div>
  );
}

function Quoted(props: { s: Session; id: string }) {
  const t = useThing(props.s, props.id, 0);
  return (
    <Show load={t}>
      {(q) =>
        q.held ? (
          <a class="quoted" href={href("post", q.id)}>
            <div class="post-head">
              <Avatar id={owner(q).id} name={owner(q).name} size={20} />
              <b>{owner(q).name}</b> <span class="muted">{handle(owner(q))} · {timeAgo(when(q))}</span>
            </div>
            <Markdown text={textOf(q)} />
          </a>
        ) : (
          <Closed what="post" />
        )
      }
    </Show>
  );
}

function Post(props: { s: Session; t: Thing; me: Me; selected?: boolean; big?: boolean }) {
  const { s, t, me } = props;
  const [quoting, setQuoting] = useState(false);
  const [menu, setMenu] = useState(false);
  const reposted = t.relations?.find((r) => r.rel === "reposts")?.to.id;
  const text = textOf(t);
  const likes = marked(t, "like");
  const liked = mine(t, "like") === 1;
  const replies = (t.contains ?? []).filter((c) => c.typed?.kind === "message").length;
  const repost = async (quote: string) => {
    if (me.posts === null) return false;
    const out = await act(s, say(me.posts, quote, { openTo: me.posts, writers: [`read@${me.posts}`], relations: [{ rel: "reposts", to: t.id }] }));
    setQuoting(false);
    setMenu(false);
    return out.ok;
  };
  // A repost with no words of its own shows the post it reposts, under a line saying who reposted.
  if (reposted !== undefined && text === "") {
    return (
      <div class={props.selected === true ? "post selected" : "post"}>
        <div class="muted small reposted-by">⟲ {owner(t).name} reposted</div>
        <RepostOf s={s} id={reposted} me={me} />
      </div>
    );
  }
  return (
    <article class={`post${props.selected === true ? " selected" : ""}${props.big === true ? " big" : ""}`} data-id={t.id}>
      <a href={href("profile", owner(t).id)}>
        <Avatar id={owner(t).id} name={owner(t).name} size={props.big === true ? 48 : 40} />
      </a>
      <div class="post-main">
        <div class="post-head">
          <a href={href("profile", owner(t).id)} class="name">
            {owner(t).name}
          </a>{" "}
          <span class="muted">
            {handle(owner(t))} · <a href={href("post", t.id)}>{timeAgo(when(t))}</a>
          </span>
        </div>
        {/* The text opens the thread, as the timestamp link does; links inside it go where they point. */}
        <div
          class="post-body"
          onClick={(e) => {
            if (props.big !== true && !(e.target instanceof Element && e.target.closest("a"))) go(href("post", t.id));
          }}
        >
          <Markdown class="post-text" text={text} />
        </div>
        {reposted !== undefined && <Quoted s={s} id={reposted} />}
        <div class="post-actions">
          <a class="act" href={href("post", t.id)} title="Reply (r)">
            ◯ {replies > 0 ? replies : ""}
          </a>
          <span class="menu-wrap">
            <button class="act" title="Repost" onClick={() => { setMenu(!menu); }}>
              ⟲ {(t.refs?.reposts ?? 0) > 0 ? t.refs?.reposts : ""}
            </button>
            {menu && (
              <div class="menu">
                <button onClick={() => void repost("")}>Repost</button>
                <button onClick={() => { setQuoting(true); setMenu(false); }}>Quote</button>
              </div>
            )}
          </span>
          <button class={liked ? "act liked" : "act"} title="Like (l)" data-like={t.id} onClick={() => void act(s, mark(t.id, "like", liked ? 0 : 1))}>
            {liked ? "♥" : "♡"} {likes.byValue["1"] ?? ""}
          </button>
        </div>
        {quoting && <Compose s={s} placeholder="Add a comment" label="Quote" autofocus onSend={repost} />}
      </div>
    </article>
  );
}

function RepostOf(props: { s: Session; id: string; me: Me }) {
  const t = useThing(props.s, props.id, 2);
  return <Show load={t}>{(p) => (p.held ? <Post s={props.s} t={p} me={props.me} /> : <Closed what="post" />)}</Show>;
}

export function Timeline(props: { s: Session }) {
  const { s } = props;
  useTitle("Home / murmur");
  const me = useMe(s);
  const feed = useProjection(s, "feed", me.follows === null ? null : { scope: me.follows, rel: "follows", n: 50 }, 2);
  const own = useProjection(s, "items", me.posts === null ? null : { scope: me.posts }, 2);
  const [sel, setSel] = useState(-1);
  const posts = [...(feed.state === "ready" ? feed.value.things : []), ...(own.state === "ready" ? own.value.things : [])]
    .filter((t) => t.held)
    .sort((a, b) => when(b) - when(a));
  const [composing, setComposing] = useState(0);
  const selected = () => posts[sel];
  useCommand("feed.next", () => { setSel((i) => Math.min(posts.length - 1, i + 1)); });
  useCommand("feed.previous", () => { setSel((i) => Math.max(0, i - 1)); });
  useCommand("feed.compose", () => { setComposing((n) => n + 1); }, () => me.posts !== null);
  useCommand(
    "feed.like",
    () => {
      const p = selected();
      if (p) void act(s, mark(p.id, "like", mine(p, "like") === 1 ? 0 : 1));
    },
    () => selected() !== undefined,
  );
  useCommand(
    "feed.reply",
    () => {
      const p = selected();
      if (p) go(href("post", p.id));
    },
    () => selected() !== undefined,
  );
  return (
    <div class="tl">
      <div class="tl-center">
        <header class="tl-head">Home</header>
        {me.posts === null ? (
          <div class="muted pad">This persona has no timeline yet.</div>
        ) : (
          <Compose
            s={s}
            placeholder="What's happening?"
            focusKey={composing}
            onSend={async (text) => {
              if (me.posts === null) return false;
              return (await act(s, say(me.posts, text, { openTo: me.posts, writers: [`read@${me.posts}`] }))).ok;
            }}
          />
        )}
        {posts.map((t, i) => (
          <Post key={t.id} s={s} t={t} me={me} selected={i === sel} />
        ))}
        {posts.length === 0 && <div class="muted pad">Nothing here yet. Follow someone from their profile.</div>}
      </div>
      <aside class="tl-side">
        <div class="card">
          <h3>Shortcuts</h3>
          <p class="muted small">
            <kbd>n</kbd> new post · <kbd>j</kbd>/<kbd>k</kbd> move · <kbd>l</kbd> like · <kbd>r</kbd> open · <kbd>Ctrl</kbd>+<kbd>Enter</kbd> send
          </p>
        </div>
      </aside>
    </div>
  );
}

/** One post with its replies, newest conversation under it, and a reply box. */
export function Thread(props: { s: Session; id: string }) {
  const { s } = props;
  useTitle("Post / murmur");
  const me = useMe(s);
  const t = useThing(s, props.id, 3);
  return (
    <div class="tl">
      <div class="tl-center">
        <header class="tl-head">
          <a href="#/home">←</a> Post
        </header>
        <Show load={t}>
          {(p) =>
            !p.held ? (
              <Closed what="post" />
            ) : (
              <>
                <Post s={s} t={p} me={me} big />
                <Compose s={s} placeholder="Post your reply" label="Reply" autofocus onSend={async (text) => (await act(s, say(p.id, text))).ok} />
                {(p.contains ?? []).filter((c) => c.typed?.kind === "message").map((c) => (
                  <Post key={c.id} s={s} t={c} me={me} />
                ))}
              </>
            )
          }
        </Show>
      </div>
      <aside class="tl-side" />
    </div>
  );
}

export function Profile(props: { s: Session; id: string }) {
  const { s } = props;
  const me = useMe(s);
  const being = useThing(s, props.id, 2);
  useTitle(being.state === "ready" && being.value.typed?.kind === "being" ? `${being.value.typed.name} (@${being.value.typed.handle ?? ""}) / murmur` : "murmur");
  return (
    <div class="tl">
      <div class="tl-center">
        <Show load={being}>
          {(b) => {
            if (!b.held || b.typed?.kind !== "being") return <Closed what="profile" />;
            const typed = b.typed;
            return (
              <>
                <div class="banner" />
                <div class="profile-head">
                  <Avatar id={b.id} name={typed.name} size={88} />
                  {props.id !== s.as && typed.posts !== null && me.follows !== null && <FollowButton s={s} follows={me.follows} posts={typed.posts} />}
                </div>
                <div class="pad">
                  <h2 class="profile-name">{typed.name}</h2>
                  <div class="muted">{handle({ id: b.id, handle: typed.handle })}</div>
                  <p>{typed.bio}</p>
                  {(b.linkedTo ?? []).length > 0 && <p class="muted small">You can see this is also {(b.linkedTo ?? []).map((l) => l.name).join(", ")}.</p>}
                </div>
                <div class="tabs">
                  <span class="tab on">Posts</span>
                </div>
                {typed.posts === null ? <div class="muted pad">No posts.</div> : <ProfilePosts s={s} posts={typed.posts} me={me} />}
              </>
            );
          }}
        </Show>
      </div>
      <aside class="tl-side" />
    </div>
  );
}

function FollowButton(props: { s: Session; follows: string; posts: string }) {
  const f = useThing(props.s, props.follows, 2);
  const following = f.state === "ready" && (f.value.relations ?? []).some((r) => r.rel === "follows" && r.to.id === props.posts);
  return (
    <button
      class={following ? "follow on" : "follow primary"}
      onClick={() => void act(props.s, following ? { do: "unrelate", scope: props.follows, rel: "follows", to: props.posts } : { do: "relate", scope: props.follows, rel: "follows", to: props.posts }).then(() => following ? undefined : act(props.s, { do: "fetch", scope: props.posts }))}
    >
      {following ? "Following" : "Follow"}
    </button>
  );
}

function ProfilePosts(props: { s: Session; posts: string; me: Me }) {
  const p = useProjection(props.s, "items", { scope: props.posts }, 2);
  return (
    <Show load={p}>
      {(v) => {
        const list = v.things.filter((t) => t.held).sort((a, b) => when(b) - when(a));
        return list.length === 0 ? <div class="muted pad">Nothing you can see yet.</div> : <>{list.map((t) => <Post key={t.id} s={props.s} t={t} me={props.me} />)}</>;
      }}
    </Show>
  );
}
