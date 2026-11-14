/**
 * Ephemeral items from the spaces of a kind: a tray of the people who have some, the viewer's own
 * first with a way to add one, ringed until the viewer has seen them all, each opening the story
 * viewer. Which stories the viewer has seen is their own setting, read by no one else; whether
 * anyone saw a story isn't recorded anywhere (VIEW). A story's end is asked of the core when it's
 * made (`until`), which the core doesn't yet enforce for an item's first grants (CF12); nothing
 * here hides a story by its age.
 */
import { createSignal, For, onCleanup, Show, type JSX } from "solid-js";
import { say } from "../../../src/inputs.ts";
import type { Action, Json, Outcome } from "../../../src/actions.ts";
import { messages, type Thing } from "../../things.ts";
import type { Provide } from "../../use-command.ts";
import { Avatar, owner, Ready } from "../../common.tsx";
import type { Picture } from "../../../src/kinds.ts";
import { opt, options, type Obj } from "../options.ts";
import { createRead } from "../read.ts";
import { Failed, useFailure } from "../../failure.tsx";
import { Modal } from "../surface.tsx";
import { StoryViewer, type StoryGroup } from "../story-viewer.tsx";

export const storiesOptions = options({
  kind: opt.text("stories"),
  /** How long a story is meant to last, in hours, asked of the core as its end. */
  lasts: opt.int(24),
  yours: opt.text("Your story"),
  reply: opt.text("Reply to {name}…"),
  add: opt.text("Add to story"),
  share: opt.text("Share to story"),
  /** How many seen stories are remembered; the oldest seen is forgotten first. */
  remember: opt.int(500),
});

export type StoriesOptions = ReturnType<typeof storiesOptions.decode>;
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
  /** The viewer, and their own place of the kind, if they have one. */
  me: () => { id: string; name: string; place: string | null };
  act: (action: Action) => Promise<Outcome>;
  upload: (scope: string, prop: string, file: Blob, progress: (sent: number, total: number) => void) => Promise<Outcome>;
  /** Where an item's picture is served, if it has one. */
  picture: (item: Thing) => string | null;
  /** The ids of the stories the viewer has seen, kept as their own setting. */
  seen: { get: () => Json | undefined; set: (v: Json) => Promise<{ ok: boolean }> };
  /** Answering someone's story privately, in a conversation with them. */
  reply: (to: string, story: Thing, text: string) => Promise<Outcome>;
  provide: Provide;
  icon: (meaning: string, label?: string) => JSX.Element;
  /** Where a person's picture is served as this space shows them, or null for none. */
  avatarOf: (who: { id: string; avatar?: Picture }) => string | null;
}

export function stories(o: StoriesOptions, n: StoriesNeeds) {
  return { draw: () => <Stories o={o} n={n} /> };
}

const seenIds = (v: Json | undefined): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);

/** People's stories for the tray, oldest story first in each; those with any unseen first, then those seen, each in the order held. */
export function trayOf(places: readonly Thing[], seen: ReadonlySet<string>, me: string): { who: { id: string; name: string; avatar?: Picture }; stories: Thing[]; seen: boolean }[] {
  const groups = places
    .filter((t) => t.held && owner(t).id !== me)
    .map((t) => ({ who: owner(t), stories: messages(t) }))
    .filter((g) => g.stories.length > 0)
    .map((g) => ({ ...g, seen: g.stories.every((s) => seen.has(s.id)) }));
  return [...groups.filter((g) => !g.seen), ...groups.filter((g) => g.seen)];
}

function Stories(props: { o: StoriesOptions; n: StoriesNeeds }) {
  const { o, n } = props;
  const held = createRead(n.changes, n.held, () => [o.kind, 1]);
  const [open, setOpen] = createSignal<{ groups: StoryGroup[]; group: number; story: number; own: boolean } | null>(null);
  const [adding, setAdding] = createSignal(false);
  // Seen here since the setting was last read back, so a second story seen before the first save returns isn't lost.
  const [here, setHere] = createSignal<string[]>([]);
  const seen = () => new Set([...seenIds(n.seen.get()), ...here()]);
  const markSeen = (item: Thing) => {
    if (seen().has(item.id)) return;
    const all = [...new Set([...seenIds(n.seen.get()), ...here(), item.id])].slice(-o.remember);
    setHere([...here(), item.id]);
    void n.seen.set(all);
  };
  const firstUnseen = (list: readonly Thing[]) => Math.max(0, list.findIndex((s) => !seen().has(s.id)));
  return (
    <section class="stories" aria-label="Stories">
      <Ready load={held()}>
        {(v) => {
          const mine = () => v.find((t) => t.held && t.id === n.me().place);
          const myStories = () => {
            const m = mine();
            return m === undefined ? [] : messages(m);
          };
          const tray = () => trayOf(v, seen(), n.me().id);
          return (
            <ul>
              <Show when={n.me().place !== null}>
                <li class="story-own">
                  <button
                    type="button"
                    class="story"
                    data-own=""
                    data-empty={myStories().length === 0 ? "" : undefined}
                    data-seen={myStories().length > 0 && myStories().every((s) => seen().has(s.id)) ? "" : undefined}
                    onClick={() => {
                      if (myStories().length === 0) setAdding(true);
                      else setOpen({ groups: [{ who: n.me(), title: n.me().name, stories: myStories() }], group: 0, story: 0, own: true });
                    }}
                  >
                    <Avatar id={n.me().id} name={n.me().name} size={58} src={n.avatarOf(n.me())} />
                    <span class="story-name">{o.yours}</span>
                  </button>
                  <button type="button" class="story-add" onClick={() => { setAdding(true); }}>
                    {n.icon("add", o.add)}
                  </button>
                </li>
              </Show>
              <For each={tray()}>
                {(g, i) => (
                  <li>
                    <button
                      type="button"
                      class="story"
                      data-story={g.who.name}
                      data-seen={g.seen ? "" : undefined}
                      onClick={() => {
                        const groups = tray().map((x) => ({ who: x.who, title: x.who.name, stories: x.stories }));
                        setOpen({ groups, group: i(), story: firstUnseen(g.stories), own: false });
                      }}
                    >
                      <Avatar id={g.who.id} name={g.who.name} size={58} src={n.avatarOf(g.who)} />
                      <span class="story-name">{g.who.name}</span>
                    </button>
                  </li>
                )}
              </For>
            </ul>
          );
        }}
      </Ready>
      <Show when={open()} keyed>
        {(at) => (
          <StoryViewer
            groups={at.groups}
            at={{ group: at.group, story: at.story }}
            picture={n.picture}
            avatarOf={n.avatarOf}
            provide={n.provide}
            icon={n.icon}
            onSeen={markSeen}
            reply={at.own ? null : (story, text) => n.reply(owner(story).id, story, text)}
            replyLabel={o.reply}
            onClose={() => { setOpen(null); }}
          />
        )}
      </Show>
      <Show when={adding() ? n.me().place : null}>
        {(place) => <AddStory o={o} n={n} place={place()} onClose={() => { setAdding(false); }} />}
      </Show>
    </section>
  );
}

/** Adding a story: a picture with words over it if wanted, kept in the viewer's own place, meant to last `lasts` hours. */
function AddStory(props: { o: StoriesOptions; n: StoriesNeeds; place: string; onClose: () => void }) {
  const { o, n } = props;
  const [file, setFile] = createSignal<File | null>(null);
  const [preview, setPreview] = createSignal<string | null>(null);
  const [text, setText] = createSignal("");
  const sharing = useFailure();
  onCleanup(() => {
    const p = preview();
    if (p !== null) URL.revokeObjectURL(p);
  });
  const share = async () => {
    const f = file();
    if (f === null) return;
    const out = await sharing.attempt(n.act(say(props.place, text().trim(), { until: Date.now() + o.lasts * 3_600_000 })));
    if (!out.ok || out.made === undefined) return;
    const up = await sharing.attempt(n.upload(out.made, "image", f, () => undefined));
    if (up.ok) props.onClose();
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
          when={preview()}
          fallback={
            <label class="story-new-choose">
              {n.icon("image")}
              <span>Select a photo from your computer</span>
              <input
                type="file"
                accept="image/*"
                class="story-new-input"
                onChange={(e) => {
                  const f = e.currentTarget.files?.[0] ?? null;
                  setFile(f);
                  setPreview(f === null ? null : URL.createObjectURL(f));
                }}
              />
            </label>
          }
        >
          {(src) => (
            <div class="story-new-preview">
              <img class="story-image" src={src()} alt="" />
              <input class="story-new-text" value={text()} placeholder="Add text" aria-label="Words over the picture" onInput={(e) => { setText(e.currentTarget.value); }} />
            </div>
          )}
        </Show>
      </div>
      <Failed reason={sharing.failed()} />
      <footer class="story-new-foot">
        <button type="button" class="story-new-share" disabled={file() === null} onClick={() => void share()}>
          <Avatar id={n.me().id} name={n.me().name} size={24} src={n.avatarOf(n.me())} /> {o.share}
        </button>
      </footer>
    </Modal>
  );
}
