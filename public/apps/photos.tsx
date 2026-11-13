/** An image feed with stories along the top. */
import { useTitle } from "../title.ts";
import { useEffect, useState } from "preact/hooks";
import { mark, say } from "../../src/inputs.ts";
import { act, marked, messages, mine, paths, textOf, timeAgo, useProjection, type Session, type Thing, when } from "../api.ts";
import { Avatar, href, owner, Show } from "../common.tsx";

const STORY_MS = 5000;

function Stories(props: { s: Session }) {
  const held = useProjection(props.s, "held", { kind: "stories" }, 1);
  const [open, setOpen] = useState<{ list: Thing[]; i: number } | null>(null);
  return (
    <>
      <div class="stories">
        <Show load={held}>
          {(v) => (
            <>
              {v.things
                .filter((t) => t.held && messages(t).length > 0)
                .map((t) => (
                  <button key={t.id} class="story" data-story={owner(t).name} onClick={() => { setOpen({ list: messages(t), i: 0 }); }}>
                    <Avatar id={owner(t).id} name={owner(t).name} size={58} ring />
                    <span class="small">{owner(t).name}</span>
                  </button>
                ))}
            </>
          )}
        </Show>
      </div>
      {open !== null && <StoryViewer list={open.list} start={open.i} onClose={() => { setOpen(null); }} />}
    </>
  );
}

function StoryViewer(props: { list: Thing[]; start: number; onClose: () => void }) {
  const [i, setI] = useState(props.start);
  const story = props.list[i];
  useEffect(() => {
    const next = setTimeout(() => {
      if (i + 1 < props.list.length) setI(i + 1);
      else props.onClose();
    }, STORY_MS);
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") props.onClose();
      if (e.key === "ArrowRight") {
        if (i + 1 < props.list.length) setI(i + 1);
        else props.onClose();
      }
      if (e.key === "ArrowLeft") setI(Math.max(0, i - 1));
    };
    addEventListener("keydown", key);
    return () => {
      clearTimeout(next);
      removeEventListener("keydown", key);
    };
  }, [i, props]);
  if (story === undefined) return null;
  return (
    <div class="story-view" onClick={props.onClose}>
      <div class="story-card" onClick={(e) => { e.stopPropagation(); }}>
        <div class="story-bars">
          {props.list.map((s, j) => (
            <span key={s.id} class={j < i ? "bar done" : j === i ? "bar run" : "bar"} />
          ))}
        </div>
        <div class="story-who">
          <Avatar id={owner(story).id} name={owner(story).name} size={32} /> <b>{owner(story).name}</b> <span class="small">{timeAgo(when(story))}</span>
        </div>
        <div class="story-text">{textOf(story)}</div>
        <button class="x story-close" onClick={props.onClose} title="Close (Esc)">
          ✕
        </button>
      </div>
    </div>
  );
}

function Photo(props: { s: Session; t: Thing }) {
  const { s, t } = props;
  const [text, setText] = useState("");
  const liked = mine(t, "like") === 1;
  const likes = marked(t, "like").byValue["1"] ?? 0;
  const comments = messages(t);
  const image = t.typed?.kind === "message" ? t.typed.image : null;
  return (
    <article class="photo" data-id={t.id}>
      <header class="photo-head">
        <Avatar id={owner(t).id} name={owner(t).name} size={32} />
        <a class="name" href={href("profile", owner(t).id)}>
          {owner(t).name}
        </a>
        <span class="muted small"> · {timeAgo(when(t))}</span>
      </header>
      {image !== null && <img class="photo-img" src={paths.blob(s, t.id, "image")} alt={textOf(t)} onDblClick={() => void act(s, mark(t.id, "like", 1))} />}
      <div class="photo-actions">
        <button class={liked ? "act liked" : "act"} data-like={t.id} onClick={() => void act(s, mark(t.id, "like", liked ? 0 : 1))}>
          {liked ? "♥" : "♡"}
        </button>
        <span class="act">◯</span>
      </div>
      <div class="photo-meta">
        <b>{likes} {likes === 1 ? "like" : "likes"}</b>
        <p>
          <b>{owner(t).name}</b> {textOf(t)}
        </p>
        {comments.map((c) => (
          <p key={c.id} class="small">
            <b>{owner(c).name}</b> {textOf(c)}
          </p>
        ))}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (text.trim() === "") return;
            void act(s, say(t.id, text.trim())).then((o) => {
              if (o.ok) setText("");
            });
          }}
        >
          <input class="photo-comment" placeholder="Add a comment…" value={text} onInput={(e) => { setText(e.currentTarget.value); }} />
        </form>
      </div>
    </article>
  );
}

export function Photos(props: { s: Session }) {
  useTitle("glimpse");
  const galleries = useProjection(props.s, "held", { kind: "gallery" }, 2);
  return (
    <div class="photos">
      <Stories s={props.s} />
      <Show load={galleries}>
        {(v) => {
          const all = v.things.flatMap((g) => messages(g)).sort((a, b) => when(b) - when(a));
          return all.length === 0 ? <div class="muted pad">No photos from people you follow yet.</div> : <>{all.map((t) => <Photo key={t.id} s={props.s} t={t} />)}</>;
        }}
      </Show>
    </div>
  );
}
