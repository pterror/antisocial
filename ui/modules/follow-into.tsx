/**
 * Following an announcement channel into a channel of one's own: what it publishes is forwarded
 * there. That's a rule of the viewer's, done as them, so it ends when they may no longer read the
 * one or write in the other.
 */
import { createSignal, For, Show, type JSX } from "solid-js";
import type { Key } from "../../client/index.ts";
import { Failed, Said, useFailure, type Answered } from "../../public/failure.tsx";
import { opt, options } from "../../public/space/options.ts";
import { Modal } from "../../public/space/surface.tsx";

export const followIntoOptions = options({
  label: opt.text("Follow"),
  note: opt.text("Get what this channel publishes in a place of yours."),
  /** What the viewer's communities and the places in them are called. */
  space: opt.text("server"),
  place: opt.text("channel"),
  /** The styles of the channels that can be followed. */
  styles: opt.texts(["announce"]),
  /** `{n}` is how many places follow. */
  count: opt.text("Following: {n}"),
});

export type FollowIntoOptions = ReturnType<typeof followIntoOptions.decode>;

export interface Followed {
  /** The rule's number. */
  id: number;
  person: Key;
  into: Key;
}

export interface Chooser {
  /** The viewer's channels in the chosen community; null until it's known. */
  places: () => readonly { id: Key; name: string }[] | null;
  /** Who follows the channel, as far as the viewer may know. */
  followed: () => readonly Followed[];
  /** Whether the viewer sees everyone's. */
  all: () => boolean;
  /** What a channel is called, and where it is. */
  about: (place: Key) => { name: string; space: string };
}

export interface FollowIntoNeeds {
  me: Key;
  /** The channel shown. */
  shown: () => { id: Key; name: string; style: string } | null;
  spaces: () => readonly { id: Key; name: string }[];
  /** Read only while the dialog is open. */
  choose: (space: () => Key | null) => Chooser;
  follow: (into: Key) => Promise<Answered>;
  stop: (f: Followed) => Promise<Answered>;
  isOpen: () => boolean;
  open: () => void;
  close: () => void;
  icon: (meaning: string, label?: string) => JSX.Element;
}

export function followInto(o: FollowIntoOptions, n: FollowIntoNeeds) {
  const source = () => {
    const s = n.shown();
    return s !== null && o.styles.includes(s.style) ? s : null;
  };
  return {
    draw: () => (
      <>
        <Show when={source()}>
          <button type="button" class="follow" onClick={() => { n.open(); }}>
            {n.icon("announce")} <span class="follow-label">{o.label}</span>
          </button>
        </Show>
        <Show when={n.isOpen() ? source() : null}>{(s) => <Dialog o={o} n={n} name={`#${s().name}`} />}</Show>
      </>
    ),
  };
}

function Dialog(props: { o: FollowIntoOptions; n: FollowIntoNeeds; name: string }) {
  const { o, n } = props;
  const [space, setSpace] = createSignal<Key | null>(null);
  const [place, setPlace] = createSignal<Key>("");
  const [done, setDone] = createSignal<string | null>(null);
  const c = n.choose(space);
  const acting = useFailure();
  const mine = () => c.followed().filter((f) => f.person === n.me);
  const start = async () => {
    const to = place();
    if (to === "") return;
    const name = c.places()?.find((p) => p.id === to)?.name ?? "";
    if ((await acting.attempt(n.follow(to))).ok) setDone(name);
  };
  return (
    <Modal label={`${o.label} ${props.name}`} class="follow-dialog" onClose={n.close}>
      <div class="follow-body">
        <span class="follow-mark" aria-hidden="true">{n.icon("announce")}</span>
        <h2>{o.label} {props.name}</h2>
        <p class="follow-note">{o.note}</p>
        <label class="follow-field">
          <span class="follow-field-label">{o.space}</span>
          <select value={space() ?? ""} onChange={(e) => { const v = e.currentTarget.value; setSpace(v === "" ? null : v); setPlace(""); setDone(null); }}>
            <option value="">Select a {o.space}</option>
            <For each={n.spaces()}>{(s) => <option value={s.id}>{s.name}</option>}</For>
          </select>
        </label>
        <label class="follow-field">
          <span class="follow-field-label">{o.place}</span>
          <select value={place()} disabled={space() === null} onChange={(e) => { setPlace(e.currentTarget.value); setDone(null); }}>
            <option value="">{c.places()?.length === 0 ? `No ${o.place}s you manage` : `Select a ${o.place}`}</option>
            <For each={c.places() ?? []}>{(p) => <option value={p.id}>#{p.name}</option>}</For>
          </select>
        </label>
        <Said text={done() === null ? null : `Following in #${done() ?? ""}. What this ${o.place} publishes shows up there.`}>{(t) => <p class="follow-done">{t}</p>}</Said>
        <Show when={mine().length > 0}>
          <section class="follow-mine" aria-label="Following in">
            <h3>Following in</h3>
            <ul>
              <For each={mine()}>
                {(f) => (
                  <li>
                    <span class="follow-mine-name">
                      #{c.about(f.into).name}
                      <Show when={c.about(f.into).space}>{(s) => <span class="follow-mine-space"> · {s()}</span>}</Show>
                    </span>
                    <button type="button" class="follow-stop" onClick={() => void acting.attempt(n.stop(f))}>Unfollow</button>
                  </li>
                )}
              </For>
            </ul>
          </section>
        </Show>
        <Show when={c.all()}>
          <p class="follow-count">{o.count.replaceAll("{n}", String(new Set(c.followed().map((f) => f.into)).size))}</p>
        </Show>
        <Failed reason={acting.failed()} />
        <footer>
          <button type="button" class="secondary" onClick={() => { n.close(); }}>Cancel</button>
          <button type="button" class="primary" disabled={place() === ""} onClick={() => void start()}>{o.label}</button>
        </footer>
      </div>
    </Modal>
  );
}
