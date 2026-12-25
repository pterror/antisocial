/**
 * A person's highlights, as circles under their profile's header: stories they chose to keep showing,
 * each set opening in the story viewer. Its owner makes one from their own profile: a name, then
 * which of their stories go in it.
 */
import { createSignal, For, Show, type Accessor, type JSX } from "solid-js";
import type { Key, Row } from "../../client/index.ts";
import { Failed, useFailure, type Answered } from "../../public/failure.tsx";
import { opt, options } from "../../public/space/options.ts";
import { Modal } from "../../public/space/surface.tsx";
import { words } from "../item.ts";
import type { Shown } from "../people.ts";
import { StoryViewer, type StoryNeeds } from "../story-viewer.tsx";

export const highlightsOptions = options({
  add: opt.text("New"),
  title: opt.text("New highlight"),
  name: opt.text("Highlight name"),
  /** What one with no name is called. */
  fallback: opt.text("Highlights"),
  /** The field answering a story; `{name}` is whose it is. */
  reply: opt.text("Reply to {name}…"),
});

export type HighlightsOptions = ReturnType<typeof highlightsOptions.decode>;

export interface HighlightsNeeds extends StoryNeeds {
  /** Whose page this is, and whether they're the viewer; null where it's nobody's. */
  person: () => { who: Shown; mine: boolean } | null;
  /** Theirs, oldest first. */
  list: () => readonly { id: Key; name: string }[];
  /** Asks for the stories in one, in their order; null while they're not here. */
  storiesIn: (highlight: Key) => Accessor<readonly Row[] | null>;
  /** Asks for all the viewer's own stories, newest first; null while they're not here. */
  own: () => Accessor<readonly Row[] | null>;
  make: (name: string, stories: readonly Key[]) => Promise<Answered>;
  reply: (to: Key, story: Row, text: string) => Promise<Answered>;
}

export function highlights(o: HighlightsOptions, n: HighlightsNeeds) {
  return { draw: () => <Show when={n.person()?.who.id} keyed><Highlights o={o} n={n} /></Show> };
}

function Highlights(props: { o: HighlightsOptions; n: HighlightsNeeds }): JSX.Element {
  const { o, n } = props;
  const [making, setMaking] = createSignal(false);
  const mine = () => n.person()?.mine === true;
  return (
    <Show when={n.list().length > 0 || mine()}>
      <section class="highlights" aria-label="Highlights">
        <ul>
          <For each={n.list().map((h) => h.id)}>{(id) => <Highlight o={o} n={n} id={id} />}</For>
          <Show when={mine()}>
            <li>
              <button type="button" class="highlight" data-new="" onClick={() => { setMaking(true); }}>
                <span class="highlight-cover">{n.icon("add")}</span>
                <span class="highlight-name">{o.add}</span>
              </button>
            </li>
          </Show>
        </ul>
        <Show when={making()}>
          <MakeHighlight o={o} n={n} onClose={() => { setMaking(false); }} />
        </Show>
      </section>
    </Show>
  );
}

function Highlight(props: { o: HighlightsOptions; n: HighlightsNeeds; id: Key }) {
  const { o, n } = props;
  const stories = n.storiesIn(props.id);
  const [open, setOpen] = createSignal(false);
  const name = () => { const given = n.list().find((h) => h.id === props.id)?.name ?? ""; return given === "" ? o.fallback : given; };
  const cover = () => { const first = stories()?.[0]; return first === undefined ? null : n.picture(first); };
  return (
    <li>
      <button type="button" class="highlight" data-id={props.id} disabled={(stories()?.length ?? 0) === 0} onClick={() => { setOpen(true); }}>
        <span class="highlight-cover">
          <Show when={cover()}>{(src) => <img src={src()} alt="" />}</Show>
        </span>
        <span class="highlight-name">{name()}</span>
      </button>
      <Show when={open() ? n.person() : null} keyed>
        {(p) => (
          <StoryViewer
            groups={[{ who: p.who, title: name(), stories: () => stories }]}
            group={0}
            start={() => 0}
            n={n}
            reply={p.mine ? null : (story, text) => n.reply(p.who.id, story, text)}
            replyLabel={o.reply}
            onClose={() => { setOpen(false); }}
          />
        )}
      </Show>
    </li>
  );
}

/** A new highlight: its name, then which of the owner's stories go in it. */
function MakeHighlight(props: { o: HighlightsOptions; n: HighlightsNeeds; onClose: () => void }) {
  const { o, n } = props;
  const [name, setName] = createSignal("");
  const [step, setStep] = createSignal(0);
  const [chosen, setChosen] = createSignal<Key[]>([]);
  const own = n.own();
  const making = useFailure();
  const [busy, setBusy] = createSignal(false);
  const done = async () => {
    setBusy(true);
    const made = await making.attempt(n.make(name().trim(), chosen()));
    setBusy(false);
    if (made.ok) props.onClose();
  };
  return (
    <Modal label={o.title} class="highlight-new" onClose={props.onClose}>
      <header class="highlight-new-head">
        <Show when={step() === 1}>
          <button type="button" class="highlight-new-back" onClick={() => { setStep(0); }}>
            {n.icon("back", "Back")}
          </button>
        </Show>
        <h2 class="highlight-new-title">{step() === 0 ? o.title : "Stories"}</h2>
        <button type="button" class="close" onClick={() => { props.onClose(); }}>
          {n.icon("close", "Close")}
        </button>
      </header>
      <Show
        when={step() === 1}
        fallback={
          <div class="highlight-new-body">
            <input class="highlight-new-name" value={name()} placeholder={o.name} aria-label={o.name} onInput={(e) => { setName(e.currentTarget.value); }} />
            <button type="button" class="highlight-new-next" disabled={name().trim() === ""} onClick={() => { setStep(1); }}>
              Next
            </button>
          </div>
        }
      >
        <ul class="highlight-new-stories">
          <For each={own()} fallback={<Show when={own() !== null}><li class="empty">You have no stories to add.</li></Show>}>
            {(s) => (
              <li>
                <button type="button" class="highlight-new-story" aria-pressed={chosen().includes(s.thing)} onClick={() => { setChosen(chosen().includes(s.thing) ? chosen().filter((x) => x !== s.thing) : [...chosen(), s.thing]); }}>
                  <Show when={n.picture(s)} fallback={<span class="highlight-new-words">{words(s.item)}</span>}>
                    {(src) => <img src={src()} alt={words(s.item)} />}
                  </Show>
                  <span class="highlight-new-check" aria-hidden="true" />
                </button>
              </li>
            )}
          </For>
        </ul>
        <Failed reason={making.failed()} />
        <footer class="highlight-new-foot">
          <button type="button" class="highlight-new-done" disabled={chosen().length === 0 || busy()} onClick={() => void done()}>
            Done
          </button>
        </footer>
      </Show>
    </Modal>
  );
}
