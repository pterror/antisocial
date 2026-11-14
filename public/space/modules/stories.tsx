/** Ephemeral items from the spaces of a kind, viewed one at a time. */
import { createEffect, createSignal, For, onCleanup, Show } from "solid-js";
import { messages, textOf, when, type Thing } from "../../things.ts";
import { useCommand, type Provide } from "../../use-command.ts";
import { Avatar, owner, Ready, Time } from "../../common.tsx";
import type { Picture } from "../../../src/kinds.ts";
import { opt, options, type Obj } from "../options.ts";
import { createRead } from "../read.ts";

export interface StoriesOptions {
  kind: string;
}

export const storiesOptions = options({
  kind: opt.text("stories"),
});

export const decodeStories = (o: Obj): StoriesOptions => storiesOptions.decode(o);

export const storiesCommands = [
  { id: "panel.close", label: "Close panel", category: "General", keys: ["Escape"], typing: true, paletteHidden: true },
  { id: "viewer.next", label: "Next photo", category: "Photos", keys: ["ArrowRight"], paletteHidden: true },
  { id: "viewer.previous", label: "Previous photo", category: "Photos", keys: ["ArrowLeft"], paletteHidden: true },
] as const;

export interface StoriesNeeds {
  /** Tells when answers already given may be out of date. */
  changes: (listener: () => void) => () => void;
  /** Every held thing of a kind. */
  held: (kind: string, depth: number) => Promise<Thing[]>;
  provide: Provide;
  /** Where a person's picture is served as this space shows them, or null for none. */
  avatarOf: (who: { id: string; avatar?: Picture }) => string | null;
}

export function stories(o: StoriesOptions, n: StoriesNeeds) {
  return { draw: () => <Stories o={o} n={n} /> };
}

/** How long one story shows, in ms. */
const STORY_MS = 5000;

function Stories(props: { o: StoriesOptions; n: StoriesNeeds }) {
  const held = createRead(props.n.changes, props.n.held, () => [props.o.kind, 1]);
  const [open, setOpen] = createSignal<Thing[] | null>(null);
  return (
    <section class="stories" aria-label="Stories">
      <Ready load={held()}>
        {(v) => (
          <ul>
            <For each={v.filter((t) => t.held && messages(t).length > 0)}>
              {(t) => (
                <li>
                  <button type="button" class="story" data-story={owner(t).name} onClick={() => { setOpen(messages(t)); }}>
                    <Avatar id={owner(t).id} name={owner(t).name} size={58} src={props.n.avatarOf(owner(t))} />
                    <span class="story-name">{owner(t).name}</span>
                  </button>
                </li>
              )}
            </For>
          </ul>
        )}
      </Ready>
      <Show when={open()} keyed>
        {(list) => <StoryViewer provide={props.n.provide} avatarOf={props.n.avatarOf} list={list} onClose={() => { setOpen(null); }} />}
      </Show>
    </section>
  );
}

function StoryViewer(props: { provide: Provide; avatarOf: StoriesNeeds["avatarOf"]; list: Thing[]; onClose: () => void }) {
  const [i, setI] = createSignal(0);
  const story = () => props.list[i()];
  const next = () => {
    if (i() + 1 < props.list.length) setI(i() + 1);
    else props.onClose();
  };
  createEffect(() => {
    i();
    const t = setTimeout(next, STORY_MS);
    onCleanup(() => {
      clearTimeout(t);
    });
  });
  useCommand(props.provide, "panel.close", () => { props.onClose(); });
  useCommand(props.provide, "viewer.next", next);
  useCommand(props.provide, "viewer.previous", () => { setI(Math.max(0, i() - 1)); });
  return (
    <Show when={story()}>
      {(s) => (
        <dialog open class="story-viewer" aria-label={`Story from ${owner(s()).name}`} onClick={() => { props.onClose(); }}>
          <article class="story-card" onClick={(e) => { e.stopPropagation(); }}>
            <ol class="story-progress" aria-label={`${String(i() + 1)} of ${String(props.list.length)}`}>
              <For each={props.list}>{(_s, j) => <li data-state={j() < i() ? "done" : j() === i() ? "playing" : "waiting"} />}</For>
            </ol>
            <header class="byline">
              <Avatar id={owner(s()).id} name={owner(s()).name} size={32} src={props.avatarOf(owner(s()))} />
              <span class="byline-name">{owner(s()).name}</span>
              <span class="byline-time">
                <Time at={when(s())} as="ago" />
              </span>
            </header>
            <p class="story-text">{textOf(s())}</p>
            <button type="button" class="close" aria-label="Close story" onClick={() => { props.onClose(); }} />
          </article>
        </dialog>
      )}
    </Show>
  );
}
