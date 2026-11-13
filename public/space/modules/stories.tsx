/** Ephemeral items from the spaces of a kind, viewed one at a time. */
import { useEffect, useState } from "preact/hooks";
import { messages, textOf, useProjection, when, type Session, type Thing } from "../../api.ts";
import { useCommand } from "../../commands.ts";
import { Avatar, owner, Show, Time } from "../../common.tsx";
import { get, type Obj } from "../options.ts";

export interface StoriesOptions {
  kind: string;
}

export const decodeStories = (o: Obj): StoriesOptions => ({ kind: get.str(o, "kind", "stories") });

export interface StoriesNeeds {
  s: Session;
}

export function stories(o: StoriesOptions, n: StoriesNeeds) {
  return { space: [{ region: "lead" as const, draw: () => <Stories o={o} n={n} /> }] };
}

/** How long one story shows, in ms. */
const STORY_MS = 5000;

function Stories(props: { o: StoriesOptions; n: StoriesNeeds }) {
  const held = useProjection(props.n.s, "held", { kind: props.o.kind }, 1);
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
