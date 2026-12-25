/**
 * A tray of the people who have stories up, the viewer first with a way to add one, each ringed until
 * the viewer has seen all of theirs and opening the story viewer.
 */
import { createEffect, createSignal, For, onCleanup, onMount, Show, untrack, type JSX } from "solid-js";
import type { Key, Row } from "../../client/index.ts";
import { Avatar } from "../../public/common.tsx";
import { Failed, useFailure, type Answered } from "../../public/failure.tsx";
import { opt, options } from "../../public/space/options.ts";
import { Modal } from "../../public/space/surface.tsx";
import type { Shown } from "../people.ts";
import { StoryViewer, type StoryGroup, type StoryNeeds } from "../story-viewer.tsx";

export const storiesOptions = options({
  yours: opt.text("Your story"),
  /** The field answering a story; `{name}` is whose it is. */
  reply: opt.text("Reply to {name}…"),
  add: opt.text("Add to story"),
  share: opt.text("Share to story"),
});

export type StoriesOptions = ReturnType<typeof storiesOptions.decode>;

export interface StoriesNeeds extends StoryNeeds {
  /** The viewer; null for a visitor, who has no stories and follows nobody. */
  me: () => Shown | null;
  /** The viewer's own that are up, oldest first; null while they're not here. */
  own: () => readonly Row[] | null;
  /** Whom the viewer follows that has some up, and whether the viewer has seen them all. */
  tray: () => readonly { who: Key; seen: boolean }[];
  who: (id: Key) => Shown;
  /** Asks for somebody's, oldest first. */
  storiesOf: StoryGroupOf;
  isSeen: (story: Row) => boolean;
  see: (story: Row) => void;
  /** Answers someone's story privately, in a conversation with them. */
  reply: (to: Key, story: Row, text: string) => Promise<Answered>;
  add: (picture: File, text: string) => Promise<Answered>;
}

/** How many people's stories are asked for, each with the picture it opens at, before anyone is pressed: about as many as the tray shows at once. */
const AHEAD = 6;

type StoryGroupOf = (who: Key) => ReturnType<StoryGroup["stories"]>;

export function stories(o: StoriesOptions, n: StoriesNeeds) {
  return { draw: () => <Show when={n.me()}>{(me) => <Stories o={o} n={n} me={me()} />}</Show> };
}

function Stories(props: { o: StoriesOptions; n: StoriesNeeds; me: Shown }): JSX.Element {
  const { o, n } = props;
  const [open, setOpen] = createSignal<{ groups: StoryGroup[]; group: number; own: boolean } | null>(null);
  const [adding, setAdding] = createSignal(false);
  const own = () => n.own() ?? [];
  /** The first not seen, or the first where all are. */
  const startOf = (all: readonly Row[]) => Math.max(0, all.findIndex((s) => !n.isSeen(s)));
  const groupOf = (who: Shown): StoryGroup => ({ who, title: who.name, stories: () => n.storiesOf(who.id) });
  return (
    <section class="stories" aria-label="Stories">
      <ul>
        <li class="story-own">
          <button
            type="button"
            class="story"
            data-own=""
            data-empty={own().length === 0 ? "" : undefined}
            data-seen={own().length > 0 && own().every(n.isSeen) ? "" : undefined}
            onClick={() => {
              if (own().length === 0) setAdding(true);
              else setOpen({ groups: [groupOf(props.me)], group: 0, own: true });
            }}
          >
            <Avatar id={props.me.id} name={props.me.name} size={58} src={props.me.picture} />
            <span class="story-name">{o.yours}</span>
          </button>
          <button type="button" class="story-add" onClick={() => { setAdding(true); }}>
            {n.icon("add", o.add)}
          </button>
        </li>
        <For each={n.tray().map((x) => x.who)}>
          {(id, i) => {
            const who = () => n.who(id);
            onMount(() => {
              if (i() >= AHEAD) return;
              const theirs = n.storiesOf(id);
              createEffect(() => {
                const all = theirs() ?? [];
                const first = all[untrack(() => startOf(all))];
                const src = first === undefined ? null : n.picture(first);
                if (src !== null) new Image().src = src;
              });
            });
            return (
              <li>
                <button
                  type="button"
                  class="story"
                  data-story={who().name}
                  data-seen={n.tray().find((x) => x.who === id)?.seen === true ? "" : undefined}
                  onClick={() => { setOpen({ groups: n.tray().map((x) => groupOf(n.who(x.who))), group: i(), own: false }); }}
                >
                  <Avatar id={id} name={who().name} size={58} src={who().picture} />
                  <span class="story-name">{who().name}</span>
                </button>
              </li>
            );
          }}
        </For>
      </ul>
      <Show when={open()} keyed>
        {(at) => (
          <StoryViewer
            groups={at.groups}
            group={at.group}
            start={(all) => (at.own ? 0 : startOf(all))}
            n={n}
            onSeen={n.see}
            reply={at.own ? null : (story, text) => n.reply(story.item?.author ?? "", story, text)}
            replyLabel={o.reply}
            onClose={() => { setOpen(null); }}
          />
        )}
      </Show>
      <Show when={adding()}>
        <AddStory o={o} n={n} me={props.me} onClose={() => { setAdding(false); }} />
      </Show>
    </section>
  );
}

/** Adding a story: a picture, with words over it if wanted. */
function AddStory(props: { o: StoriesOptions; n: StoriesNeeds; me: Shown; onClose: () => void }) {
  const { o, n } = props;
  const [file, setFile] = createSignal<{ file: File; preview: string } | null>(null);
  const [text, setText] = createSignal("");
  const [busy, setBusy] = createSignal(false);
  const sharing = useFailure();
  onCleanup(() => {
    const f = file();
    if (f !== null) URL.revokeObjectURL(f.preview);
  });
  const share = async () => {
    const f = file();
    if (f === null || busy()) return;
    setBusy(true);
    const out = await sharing.attempt(n.add(f.file, text().trim()));
    setBusy(false);
    if (out.ok) props.onClose();
  };
  return (
    <Modal label={o.add} class="story-new" onClose={props.onClose}>
      <header class="story-new-head">
        <h2 class="story-new-title">{o.add}</h2>
        <button type="button" class="close" onClick={() => { props.onClose(); }}>
          {n.icon("close", "Close")}
        </button>
      </header>
      <div class="story-new-body">
        <Show
          when={file()}
          fallback={
            <label class="story-new-choose">
              {n.icon("image")}
              <span>Select a photo from your computer</span>
              <input
                type="file"
                accept="image/*"
                class="story-new-input"
                onChange={(e) => {
                  const f = e.currentTarget.files?.[0];
                  if (f !== undefined) setFile({ file: f, preview: URL.createObjectURL(f) });
                }}
              />
            </label>
          }
        >
          {(f) => (
            <div class="story-new-preview">
              <img class="story-image" src={f().preview} alt="" />
              <input class="story-new-text" value={text()} placeholder="Add text" aria-label="Words over the picture" onInput={(e) => { setText(e.currentTarget.value); }} />
            </div>
          )}
        </Show>
      </div>
      <Failed reason={sharing.failed()} />
      <footer class="story-new-foot">
        <button type="button" class="story-new-share" disabled={file() === null || busy()} onClick={() => void share()}>
          <Avatar id={props.me.id} name={props.me.name} size={24} src={props.me.picture} /> {o.share}
        </button>
      </footer>
    </Modal>
  );
}
