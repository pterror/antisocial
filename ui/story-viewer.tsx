/**
 * Stories shown one at a time over everything: a bar per story filling while it shows, a press on the
 * left or right of the picture to step, holding it down to pause, arrows beside it, and a reply field
 * for someone else's. From one person's last story it goes on to the next person's, whose stories are
 * asked for while the one before is shown.
 */
import { createEffect, createMemo, createSignal, For, getOwner, on, onCleanup, onMount, runWithOwner, Show, untrack, type Accessor, type JSX } from "solid-js";
import type { Key, Row } from "../client/index.ts";
import { Avatar, Time } from "../public/common.tsx";
import { Failed, Said, useFailure, type Answered } from "../public/failure.tsx";
import { dismissed } from "../public/space/surface.tsx";
import { useCommand, type Provide } from "../public/use-command.ts";
import { when, words } from "./item.ts";
import type { Shown } from "./people.ts";

export const storyViewerCommands = [
  { id: "panel.close", label: "Close panel", category: "General", keys: ["Escape"], typing: true, paletteHidden: true },
  { id: "viewer.next", label: "Next photo", category: "Photos", keys: ["ArrowRight"], paletteHidden: true },
  { id: "viewer.previous", label: "Previous photo", category: "Photos", keys: ["ArrowLeft"], paletteHidden: true },
] as const;

/** How long one story shows, in ms. */
export const STORY_MS = 5000;
/** A press held longer than this (ms) pauses rather than steps. */
const HOLD_MS = 220;

export interface StoryGroup {
  who: Shown;
  /** What the viewer's header names: the person, or a highlight's name. */
  title: string;
  /** Asks for them, oldest first, for as long as the owner lives; null while they're not here. */
  stories: () => Accessor<readonly Row[] | null>;
}

export interface StoryNeeds {
  picture: (story: Row) => string | null;
  /** Takes a story back that hasn't been sent, while that can be; null when it can't. */
  takeBack?: (story: Row) => (() => void) | null;
  provide: Provide;
  icon: (meaning: string, label?: string) => JSX.Element;
}

export interface StoryViewerProps {
  groups: readonly StoryGroup[];
  /** Which group to start at. */
  group: number;
  /** Which of a group's stories it starts with, when it's come to going forward. */
  start: (stories: readonly Row[]) => number;
  n: StoryNeeds;
  /** Called with each story as it shows. */
  onSeen?: (story: Row) => void;
  /** Answering a story privately; null for one's own stories. */
  reply: ((story: Row, text: string) => Promise<Answered>) | null;
  /** The words of the reply field; `{name}` is whose story it is. */
  replyLabel: string;
  onClose: () => void;
}

export function StoryViewer(props: StoryViewerProps) {
  const { n } = props;
  const owner = getOwner();
  const [group, setGroup] = createSignal(untrack(() => props.group));
  /** Which story of the group; null until its stories are here. */
  const [index, setIndex] = createSignal<number | null>(null);
  const [paused, setPaused] = createSignal(false);
  const [typing, setTyping] = createSignal(false);
  const g = () => props.groups[group()];
  const asked = new Map<number, Accessor<readonly Row[] | null>>();
  const [taken, setTaken] = createSignal<ReadonlySet<Key>>(new Set());
  /** A group's stories; one that ends meanwhile stays, for the others not to move under whoever looks, but not one they took back. */
  const of = (i: number): Accessor<readonly Row[] | null> => {
    let a = asked.get(i);
    if (a === undefined) {
      a = runWithOwner(owner, () => untrack(() => {
        const now = props.groups[i]?.stories() ?? (() => []);
        return createMemo<readonly Row[] | null>((was) => {
          const rows = now()?.filter((r) => !taken().has(r.thing)) ?? null;
          if (rows === null || was === null) return rows;
          return [...was.filter((s) => !taken().has(s.thing)).map((s) => rows.find((r) => r.thing === s.thing) ?? s), ...rows.filter((r) => !was.some((s) => s.thing === r.thing))];
        }, null);
      })) ?? (() => []);
      asked.set(i, a);
    }
    return a;
  };
  const stories = () => of(group())() ?? [];
  const story = () => { const i = index(); return i === null ? undefined : stories()[i]; };
  const key = createMemo((): Key | null => story()?.thing ?? null);
  /** Going back into a group shows its last. */
  let backward = false;
  const enter = (to: number, back: boolean) => {
    backward = back;
    setIndex(null);
    setGroup(to);
  };
  const next = () => {
    const i = index();
    if (i !== null && i + 1 < stories().length) setIndex(i + 1);
    else if (group() + 1 < props.groups.length) enter(group() + 1, false);
    else props.onClose();
  };
  const previous = () => {
    const i = index();
    if (i !== null && i > 0) setIndex(i - 1);
    else if (group() > 0) enter(group() - 1, true);
  };
  /** On to the one after, which then stands where this did. */
  const takeBack = (id: Key, back: () => void) => {
    const last = (index() ?? 0) + 1 >= stories().length;
    if (last) next();
    setTaken(new Set([...taken(), id]));
    back();
  };
  createEffect(() => {
    const all = of(group())();
    if (group() + 1 < props.groups.length) of(group() + 1);
    if (all === null || untrack(index) !== null) return;
    if (all.length === 0) untrack(backward ? previous : next);
    else setIndex(backward ? all.length - 1 : untrack(() => props.start(all)));
  });
  // The time left of the story showing, kept across pauses; a new story starts from the whole.
  let left = STORY_MS;
  let started = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const stop = () => {
    clearTimeout(timer);
    timer = undefined;
  };
  createEffect(on(key, () => {
    left = STORY_MS;
    const s = untrack(story);
    if (s !== undefined) props.onSeen?.(s);
  }));
  createEffect(() => {
    const now = key();
    stop();
    if (now === null || paused() || typing()) return;
    started = Date.now();
    timer = setTimeout(next, left);
    onCleanup(() => {
      left = Math.max(0, left - (Date.now() - started));
      stop();
    });
  });
  useCommand(n.provide, "panel.close", () => { props.onClose(); });
  useCommand(n.provide, "viewer.next", next);
  useCommand(n.provide, "viewer.previous", previous);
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
        {n.icon("close", "Close")}
      </button>
      <button type="button" class="story-step" data-step="previous" disabled={group() === 0 && (index() ?? 0) === 0} onClick={previous}>
        {n.icon("chevron-right", "Previous")}
      </button>
      <Show when={key()} keyed>
        {(id) => {
          const s = () => stories().find((x) => x.thing === id);
          return (
          <article class="story-card" data-id={id} style={{ "--story-ms": `${String(STORY_MS)}ms` }}>
            <ol class="story-progress" aria-label={`${String((index() ?? 0) + 1)} of ${String(stories().length)}`}>
              <For each={stories()}>{(_s, j) => <li data-state={j() < (index() ?? 0) ? "done" : j() === index() ? "playing" : "waiting"} />}</For>
            </ol>
            <header class="story-head">
              <Avatar id={g()?.who.id ?? ""} name={g()?.who.name ?? ""} size={32} src={g()?.who.picture ?? null} />
              <span class="story-name">{g()?.title}</span>
              <span class="story-time">
                <Time at={when(s()?.item)} as="ago" />
              </span>
              <button type="button" class="story-pause" aria-pressed={paused()} onClick={() => { setPaused(!paused()); }}>
                {paused() ? n.icon("play", "Play") : n.icon("pause", "Pause")}
              </button>
            </header>
            <div class="story-picture" onPointerDown={press} onPointerUp={release} onPointerCancel={() => { setPaused(false); }}>
              <Show when={(() => { const row = s(); return row === undefined ? null : n.picture(row); })()}>{(src) => <img class="story-image" src={src()} alt={words(s()?.item)} draggable={false} />}</Show>
              <Show when={words(s()?.item) !== ""}>
                <p class="story-text">{words(s()?.item)}</p>
              </Show>
            </div>
            <Show when={(() => { const row = s(); return row === undefined ? null : n.takeBack?.(row); })()}>
              {(back) => (
                <p class="item-waiting story-waiting">
                  Not sent yet{" "}
                  <button type="button" class="item-take-back" onClick={() => { takeBack(id, back()); }}>
                    Discard
                  </button>
                </p>
              )}
            </Show>
            <Show when={props.reply}>
              {(reply) => <Reply name={g()?.who.name ?? ""} label={props.replyLabel} reply={async (text) => { const row = s(); return row === undefined ? { ok: false, reason: "This story is gone." } : reply()(row, text); }} icon={n.icon} onTyping={setTyping} />}
            </Show>
          </article>
          );
        }}
      </Show>
      <button type="button" class="story-step" data-step="next" onClick={next}>
        {n.icon("chevron-right", "Next")}
      </button>
      </div>
    </div>
  );
}

function Reply(props: { name: string; label: string; reply: (text: string) => Promise<Answered>; icon: StoryNeeds["icon"]; onTyping: (typing: boolean) => void }) {
  const [text, setText] = createSignal("");
  const [sent, setSent] = createSignal(false);
  const sending = useFailure();
  onCleanup(() => { props.onTyping(false); });
  const send = async () => {
    const t = text().trim();
    if (t === "") return;
    const out = await sending.attempt(props.reply(t));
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
      <Said text={sent() ? "Message sent" : null}>{(t) => <span class="story-reply-sent">{t}</span>}</Said>
      <Failed reason={sending.failed()} />
    </form>
  );
}
