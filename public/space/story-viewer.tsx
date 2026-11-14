/**
 * Stories shown one at a time over everything, as Instagram's viewer: a bar per story filling while
 * it shows, a press on the left or right of the picture to step, holding it down to pause, arrows
 * beside it, and a reply field for someone else's. From one person's last story it goes on to the
 * next person's. A piece the modules showing stories share; it reads and writes nothing itself.
 */
import { createEffect, createSignal, For, on, onCleanup, onMount, Show, type JSX } from "solid-js";
import type { Outcome } from "../../src/actions.ts";
import { textOf, when, type Thing } from "../things.ts";
import { Avatar, Time } from "../common.tsx";
import type { Picture } from "../../src/kinds.ts";
import { useCommand, type Provide } from "../use-command.ts";
import { Failed, useFailure } from "../failure.tsx";
import { dismissed } from "./surface.tsx";

/** How long one story shows, in ms. */
export const STORY_MS = 5000;
/** A press held longer than this (ms) pauses rather than steps. */
const HOLD_MS = 220;

export interface StoryGroup {
  who: { id: string; name: string; avatar?: Picture };
  /** What the viewer's header names: the person, or a highlight's name. */
  title: string;
  stories: Thing[];
}

export interface StoryViewerProps {
  groups: readonly StoryGroup[];
  /** Which group and story to start at. */
  at: { group: number; story: number };
  picture: (item: Thing) => string | null;
  /** Where a person's picture is served, or null for none. */
  avatarOf: (who: { id: string; avatar?: Picture }) => string | null;
  provide: Provide;
  icon: (meaning: string, label?: string) => JSX.Element;
  /** Called with each story as it shows. */
  onSeen?: (item: Thing) => void;
  /** Answering a story privately; null for one's own stories. */
  reply: ((story: Thing, text: string) => Promise<Outcome>) | null;
  /** The words of the reply field; `{name}` is whose story it is. */
  replyLabel: string;
  onClose: () => void;
}

export function StoryViewer(props: StoryViewerProps) {
  const [group, setGroup] = createSignal(props.at.group);
  const [index, setIndex] = createSignal(props.at.story);
  const [paused, setPaused] = createSignal(false);
  const [typing, setTyping] = createSignal(false);
  const g = () => props.groups[group()];
  const story = () => g()?.stories[index()];
  const next = () => {
    const now = g();
    if (now !== undefined && index() + 1 < now.stories.length) setIndex(index() + 1);
    else if (group() + 1 < props.groups.length) {
      setGroup(group() + 1);
      setIndex(0);
    } else props.onClose();
  };
  const previous = () => {
    if (index() > 0) setIndex(index() - 1);
    else if (group() > 0) {
      const before = props.groups[group() - 1];
      setGroup(group() - 1);
      setIndex(Math.max(0, (before?.stories.length ?? 1) - 1));
    }
  };
  // The time left of the story showing, kept across pauses; a new story starts from the whole.
  let left = STORY_MS;
  let started = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const stop = () => {
    if (timer !== undefined) clearTimeout(timer);
    timer = undefined;
  };
  createEffect(on([group, index], () => {
    left = STORY_MS;
    const s = story();
    if (s !== undefined) props.onSeen?.(s);
  }));
  // Its cleanup reads only the viewer's own signals: the groups may be gone by the time it runs.
  createEffect(() => {
    const g0 = group();
    const i0 = index();
    stop();
    if (paused() || typing()) return;
    started = Date.now();
    timer = setTimeout(next, left);
    onCleanup(() => {
      if (group() === g0 && index() === i0) left = Math.max(0, left - (Date.now() - started));
      stop();
    });
  });
  onCleanup(stop);
  useCommand(props.provide, "panel.close", () => { props.onClose(); });
  useCommand(props.provide, "viewer.next", next);
  useCommand(props.provide, "viewer.previous", previous);
  let pressedAt = 0;
  const press = (e: PointerEvent) => {
    pressedAt = Date.now();
    setPaused(true);
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  };
  const release = (e: PointerEvent) => {
    const held = Date.now() - pressedAt;
    setPaused(false);
    if (held >= HOLD_MS) return;
    const box = (e.currentTarget as HTMLElement).getBoundingClientRect();
    if (e.clientX - box.left < box.width / 3) previous();
    else next();
  };
  let box!: HTMLDivElement;
  onMount(() => { dismissed(box, props.onClose); });
  return (
    <div ref={box} class="story-viewer" role="dialog" aria-modal="true" aria-label={`Story from ${g()?.title ?? ""}`} data-paused={paused() || typing() ? "" : undefined}>
      <div class="story-stage">
      <button type="button" class="story-close" onClick={() => { props.onClose(); }}>
        {props.icon("close", "Close")}
      </button>
      <button type="button" class="story-step" data-step="previous" disabled={group() === 0 && index() === 0} onClick={previous}>
        {props.icon("chevron-right", "Previous")}
      </button>
      <Show when={story()} keyed>
        {(s) => (
          <article class="story-card" data-id={s.id} style={{ "--story-ms": `${String(STORY_MS)}ms` }}>
            <ol class="story-progress" aria-label={`${String(index() + 1)} of ${String(g()?.stories.length ?? 0)}`}>
              <For each={g()?.stories ?? []}>{(_s, j) => <li data-state={j() < index() ? "done" : j() === index() ? "playing" : "waiting"} />}</For>
            </ol>
            <header class="story-head">
              <Avatar id={g()?.who.id ?? ""} name={g()?.who.name ?? ""} size={32} src={g() === undefined ? null : props.avatarOf(g()?.who ?? { id: "" })} />
              <span class="story-name">{g()?.title}</span>
              <span class="story-time">
                <Time at={when(s)} as="ago" />
              </span>
              <button type="button" class="story-pause" aria-pressed={paused()} onClick={() => { setPaused(!paused()); }}>
                {paused() ? props.icon("play", "Play") : props.icon("pause", "Pause")}
              </button>
            </header>
            <div class="story-picture" onPointerDown={press} onPointerUp={release} onPointerCancel={() => { setPaused(false); }}>
              <Show when={props.picture(s)}>{(src) => <img class="story-image" src={src()} alt={textOf(s)} draggable={false} />}</Show>
              <Show when={textOf(s) !== ""}>
                <p class="story-text">{textOf(s)}</p>
              </Show>
            </div>
            <Show when={props.reply}>
              {(reply) => <Reply story={s} name={g()?.who.name ?? ""} label={props.replyLabel} reply={reply()} icon={props.icon} onTyping={setTyping} />}
            </Show>
          </article>
        )}
      </Show>
      <button type="button" class="story-step" data-step="next" onClick={next}>
        {props.icon("chevron-right", "Next")}
      </button>
      </div>
    </div>
  );
}

function Reply(props: { story: Thing; name: string; label: string; reply: (story: Thing, text: string) => Promise<Outcome>; icon: StoryViewerProps["icon"]; onTyping: (typing: boolean) => void }) {
  const [text, setText] = createSignal("");
  const [sent, setSent] = createSignal(false);
  const sending = useFailure();
  const send = async () => {
    const t = text().trim();
    if (t === "") return;
    const out = await sending.attempt(props.reply(props.story, t));
    if (!out.ok) return;
    setText("");
    setSent(true);
  };
  return (
    <form
      class="story-reply"
      onSubmit={(e) => {
        e.preventDefault();
        void send();
      }}
    >
      <input
        class="story-reply-input"
        value={text()}
        placeholder={props.label.replace("{name}", props.name)}
        aria-label={props.label.replace("{name}", props.name)}
        onInput={(e) => {
          setText(e.currentTarget.value);
          setSent(false);
        }}
        onFocus={() => { props.onTyping(true); }}
        onBlur={() => { props.onTyping(false); }}
      />
      <Show when={text().trim() !== ""}>
        <button type="submit" class="story-reply-send">
          {props.icon("send", "Send")}
        </button>
      </Show>
      <Show when={sent()}>
        <span class="story-reply-sent" role="status">
          Message sent
        </span>
      </Show>
      <Failed reason={sending.failed()} />
    </form>
  );
}
