/** A forum: communities, posts with votes, sorting, and nested comments. */
import { useTitle } from "../title.ts";
import { useRef, useState } from "preact/hooks";
import { Editor } from "../text/editor.tsx";
import { Markdown } from "../text/reader.tsx";
import { mark, say } from "../../src/inputs.ts";
import { act, marked, messages, mine, textOf, timeAgo, titleOf, useProjection, useThing, type Session, type Thing, when } from "../api.ts";
import { Closed, href, owner, Show } from "../common.tsx";

type Sort = "hot" | "new" | "top";

const score = (t: Thing): number => marked(t, "vote").sum;

/** Score decayed by age, so newer posts with some votes rise above old ones with a few more. */
function hot(t: Thing): number {
  const hours = (Date.now() - when(t)) / 3_600_000;
  return (score(t) + 1) / Math.pow(hours + 2, 1.5);
}

function sorted(list: Thing[], by: Sort): Thing[] {
  const key = by === "new" ? (t: Thing) => when(t) : by === "top" ? score : hot;
  return [...list].sort((a, b) => key(b) - key(a));
}

function postTitle(t: Thing): string {
  return (t.typed?.kind === "message" ? t.typed.title : null) ?? textOf(t).slice(0, 80);
}

function Votes(props: { s: Session; t: Thing; vertical?: boolean }) {
  const my = mine(props.t, "vote");
  const vote = (v: number) => void act(props.s, mark(props.t.id, "vote", my === v ? 0 : v));
  return (
    <div class={props.vertical === true ? "votes vertical" : "votes"}>
      <button class={my === 1 ? "up on" : "up"} title="Upvote" data-vote={`up:${props.t.id}`} onClick={() => { vote(1); }}>
        ▲
      </button>
      <span class="score">{score(props.t)}</span>
      <button class={my === -1 ? "down on" : "down"} title="Downvote" onClick={() => { vote(-1); }}>
        ▼
      </button>
    </div>
  );
}

function Reply(props: { s: Session; on: string; forum: string; onDone?: () => void; label?: string }) {
  const [text, setText] = useState("");
  const form = useRef<HTMLFormElement>(null);
  return (
    <form
      ref={form}
      class="forum-reply"
      onSubmit={(e) => {
        e.preventDefault();
        if (text.trim() === "") return;
        void act(props.s, say(props.on, text.trim(), { openTo: props.forum })).then((o) => {
          if (o.ok) {
            setText("");
            props.onDone?.();
          }
        });
      }}
    >
      <Editor name="forum-reply" label="What are your thoughts?" value={text} onChange={setText} onSubmit={() => { form.current?.requestSubmit(); }} tools />
      <button class="primary" type="submit" disabled={text.trim() === ""}>
        {props.label ?? "Comment"}
      </button>
    </form>
  );
}

function Comment(props: { s: Session; t: Thing; forum: string; depth: number }) {
  const { s, t } = props;
  const [open, setOpen] = useState(true);
  const [replying, setReplying] = useState(false);
  const children = sorted(messages(t), "top");
  return (
    <div class="comment" data-id={t.id}>
      <div class="comment-head">
        <button class="collapse" onClick={() => { setOpen(!open); }} title={open ? "Collapse" : "Expand"}>
          {open ? "[–]" : "[+]"}
        </button>
        <a class="name" href={href("profile", owner(t).id)}>
          {owner(t).name}
        </a>
        <span class="muted small">
          {" "}
          · {score(t)} points · {timeAgo(when(t))}
        </span>
      </div>
      {open && (
        <div class="comment-body">
          <Markdown text={textOf(t)} />
          <div class="comment-actions">
            <Votes s={s} t={t} />
            <button class="link" onClick={() => { setReplying(!replying); }}>
              Reply
            </button>
          </div>
          {replying && <Reply s={s} on={t.id} forum={props.forum} label="Reply" onDone={() => { setReplying(false); }} />}
          <div class="children">
            {children.map((c) => (
              <CommentLoader key={c.id} s={s} id={c.id} forum={props.forum} depth={props.depth + 1} />
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

/** Each comment loads its own replies, so a deep thread costs what's open on screen. */
function CommentLoader(props: { s: Session; id: string; forum: string; depth: number }) {
  const t = useThing(props.s, props.id, 2);
  return <Show load={t}>{(c) => (c.held ? <Comment s={props.s} t={c} forum={props.forum} depth={props.depth} /> : null)}</Show>;
}

export function Forum(props: { s: Session; forum: string | null; post: string | null }) {
  const { s } = props;
  const forums = useProjection(s, "held", { kind: "community" }, 0);
  const forumId = props.forum ?? (forums.state === "ready" ? (forums.value.ids[0] ?? null) : null);
  const forum = useThing(s, forumId, 2);
  useTitle(forum.state === "ready" ? `${titleOf(forum.value)} · thicket` : "thicket");
  const [sort, setSort] = useState<Sort>("hot");
  const [posting, setPosting] = useState(false);
  const newPost = useRef<HTMLFormElement>(null);
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  return (
    <div class="forum">
      <Show load={forum}>
        {(f) =>
          !f.held ? (
            <Closed what="community" />
          ) : (
            <>
              <div class="forum-banner">
                <div class="forum-icon">{(titleOf(f)[0] ?? "?").toUpperCase()}</div>
                <div>
                  <h1>{titleOf(f)}</h1>
                  <div class="muted">{f.typed?.kind === "place" ? f.typed.topic : ""}</div>
                </div>
              </div>
              <div class="forum-body">
                <div class="forum-main">
                  {props.post !== null ? (
                    <PostPage s={s} id={props.post} forum={f.id} />
                  ) : (
                    <>
                      <div class="sortbar">
                        {(["hot", "new", "top"] as const).map((k) => (
                          <button key={k} class={sort === k ? "on" : ""} onClick={() => { setSort(k); }}>
                            {k[0]?.toUpperCase()}
                            {k.slice(1)}
                          </button>
                        ))}
                        <button class="primary right" onClick={() => { setPosting(!posting); }}>
                          Create post
                        </button>
                      </div>
                      {posting && (
                        <form
                          ref={newPost}
                          class="card new-post"
                          onSubmit={(e) => {
                            e.preventDefault();
                            if (title.trim() === "") return;
                            void act(s, say(f.id, body.trim(), { openTo: f.id, props: { title: title.trim() } })).then((o) => {
                              if (o.ok) {
                                setTitle("");
                                setBody("");
                                setPosting(false);
                              }
                            });
                          }}
                        >
                          <input placeholder="Title" value={title} onInput={(e) => { setTitle(e.currentTarget.value); }} />
                          <Editor name="forum-post" label="Text (optional)" value={body} onChange={setBody} onSubmit={() => { newPost.current?.requestSubmit(); }} tools />
                          <button class="primary" type="submit">
                            Post
                          </button>
                        </form>
                      )}
                      {sorted(messages(f), sort).map((p) => (
                        <div key={p.id} class="forum-post" data-id={p.id}>
                          <Votes s={s} t={p} vertical />
                          <a class="forum-post-main" href={href("forum", f.id, p.id)}>
                            <div class="muted small">
                              Posted by {owner(p).name} · {timeAgo(when(p))}
                            </div>
                            <h3>{postTitle(p)}</h3>
                            <div class="muted small">💬 {messages(p).length} comments</div>
                          </a>
                        </div>
                      ))}
                    </>
                  )}
                </div>
                <aside class="forum-side card">
                  <h3>About this community</h3>
                  <p>{f.typed?.kind === "place" ? f.typed.topic : ""}</p>
                  <p class="muted small">{messages(f).length} posts</p>
                </aside>
              </div>
            </>
          )
        }
      </Show>
    </div>
  );
}

function PostPage(props: { s: Session; id: string; forum: string }) {
  const t = useThing(props.s, props.id, 2);
  return (
    <Show load={t}>
      {(p) =>
        !p.held ? (
          <Closed what="post" />
        ) : (
          <div class="card post-page">
            <a href={href("forum", props.forum)} class="muted small">
              ← back to posts
            </a>
            <div class="post-page-head">
              <Votes s={props.s} t={p} vertical />
              <div>
                <div class="muted small">
                  Posted by {owner(p).name} · {timeAgo(when(p))}
                </div>
                <h2>{postTitle(p)}</h2>
                <Markdown text={textOf(p)} />
              </div>
            </div>
            <Reply s={props.s} on={p.id} forum={props.forum} />
            {sorted(messages(p), "top").map((c) => (
              <CommentLoader key={c.id} s={props.s} id={c.id} forum={props.forum} depth={0} />
            ))}
          </div>
        )
      }
    </Show>
  );
}
