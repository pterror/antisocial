/**
 * A person's highlights, as circles under their profile's header: stories they chose to keep showing,
 * each set opening in the story viewer. A highlight is a thing of the options' `kind` born in the
 * person's own place of stories, so whoever reads their stories reads it; each story in it is an
 * inclusion (an item whose only content is an `includes` relation to the story), so the story's own
 * readers still decide who sees it. Its owner makes one from their own profile: a name, then which of
 * their stories go in it.
 */
import { createSignal, For, Show, type JSX } from "solid-js";
import { make } from "../../../src/inputs.ts";
import type { Action, Outcome } from "../../../src/actions.ts";
import { inclusion, textOf, type Thing } from "../../things.ts";
import type { Provide } from "../../use-command.ts";
import { opt, options, type Obj } from "../options.ts";
import { createRead, readyValue } from "../read.ts";
import { Failed, useFailure } from "../../failure.tsx";
import { Modal } from "../surface.tsx";
import { StoryViewer } from "../story-viewer.tsx";
import type { Picture } from "../../../src/kinds.ts";

export const highlightsOptions = options({
  kind: opt.text("highlight"),
  add: opt.text("New"),
  title: opt.text("New highlight"),
  name: opt.text("Highlight name"),
  fallback: opt.text("Highlights"),
  reply: opt.text("Reply to {name}…"),
});

export type HighlightsOptions = ReturnType<typeof highlightsOptions.decode>;
export const decodeHighlights = (o: Obj): HighlightsOptions => highlightsOptions.decode(o);

export interface HighlightsNeeds {
  changes: (listener: () => void) => () => void;
  items: (scope: string, depth: number) => Promise<Thing[]>;
  things: (ids: readonly string[], depth: number) => Promise<Thing[]>;
  /** Whose profile this is, with their place of stories, and whether they're the viewer. */
  person: () => { id: string; name: string; place: string | null; mine: boolean } | null;
  act: (action: Action) => Promise<Outcome>;
  picture: (item: Thing) => string | null;
  avatarOf: (who: { id: string; avatar?: Picture }) => string | null;
  reply: (to: string, story: Thing, text: string) => Promise<Outcome>;
  provide: Provide;
  icon: (meaning: string, label?: string) => JSX.Element;
}

export function highlights(o: HighlightsOptions, n: HighlightsNeeds) {
  return { draw: () => <Highlights o={o} n={n} /> };
}

/** A highlight's name, from its own props. */
const nameOf = (t: Thing, fallback: string): string => {
  const v = t.props?.name;
  return typeof v === "string" && v !== "" ? v : fallback;
};

/** The highlights in a place, oldest first, each with the ids of the stories it includes. */
export function highlightsIn(items: readonly Thing[], kind: string): { id: string; thing: Thing; stories: string[] }[] {
  return items.filter((t) => t.held && t.kind === kind).map((t) => ({ id: t.id, thing: t, stories: (t.contains ?? []).flatMap((c) => { const to = inclusion(c); return to === null ? [] : [to]; }) }));
}

function Highlights(props: { o: HighlightsOptions; n: HighlightsNeeds }) {
  const { o, n } = props;
  const place = createRead(n.changes, n.items, () => {
    const p = n.person()?.place ?? null;
    return p === null ? null : [p, 3];
  });
  const list = () => highlightsIn(readyValue(place()) ?? [], o.kind);
  const stories = createRead(n.changes, (ids: string, depth: number) => n.things(ids.split(" "), depth), () => {
    const ids = [...new Set(list().flatMap((h) => h.stories))];
    return ids.length === 0 ? null : [ids.join(" "), 1];
  });
  const storyOf = (id: string) => (readyValue(stories()) ?? []).find((s) => s.id === id && s.held);
  const shown = (h: { stories: string[] }) => h.stories.flatMap((id) => { const s = storyOf(id); return s === undefined ? [] : [s]; });
  const [open, setOpen] = createSignal<number | null>(null);
  const [making, setMaking] = createSignal(false);
  const mine = () => n.person()?.mine === true;
  const opened = () => {
    const i = open();
    const who = n.person();
    const h = i === null ? undefined : list()[i];
    return h === undefined || who === null ? null : { h, who };
  };
  return (
    <Show when={list().length > 0 || mine()}>
      <section class="highlights" aria-label="Highlights">
        <ul>
          <For each={list()}>
            {(h, i) => {
              const cover = () => {
                const first = shown(h)[0];
                return first === undefined ? null : n.picture(first);
              };
              return (
                <li>
                  <button type="button" class="highlight" data-id={h.id} disabled={shown(h).length === 0} onClick={() => { setOpen(i()); }}>
                    <span class="highlight-cover">
                      <Show when={cover()}>{(src) => <img src={src()} alt="" />}</Show>
                    </span>
                    <span class="highlight-name">{nameOf(h.thing, o.fallback)}</span>
                  </button>
                </li>
              );
            }}
          </For>
          <Show when={mine()}>
            <li>
              <button type="button" class="highlight" data-new="" onClick={() => { setMaking(true); }}>
                <span class="highlight-cover">{n.icon("add")}</span>
                <span class="highlight-name">{o.add}</span>
              </button>
            </li>
          </Show>
        </ul>
        <Show when={opened()}>
          {(at) => (
            <StoryViewer
              groups={[{ who: at().who, title: nameOf(at().h.thing, o.fallback), stories: shown(at().h) }]}
              at={{ group: 0, story: 0 }}
              picture={n.picture}
              avatarOf={n.avatarOf}
              provide={n.provide}
              icon={n.icon}
              reply={mine() ? null : (story, text) => n.reply(at().who.id, story, text)}
              replyLabel={o.reply}
              onClose={() => { setOpen(null); }}
            />
          )}
        </Show>
        <Show when={making() ? n.person()?.place : null}>
          {(p) => <MakeHighlight o={o} n={n} place={p()} onClose={() => { setMaking(false); }} />}
        </Show>
      </section>
    </Show>
  );
}

/** A new highlight: its name, then which of the owner's stories go in it. */
function MakeHighlight(props: { o: HighlightsOptions; n: HighlightsNeeds; place: string; onClose: () => void }) {
  const { o, n } = props;
  const [name, setName] = createSignal("");
  const [step, setStep] = createSignal(0);
  const [chosen, setChosen] = createSignal<string[]>([]);
  const own = createRead(n.changes, n.items, () => [props.place, 0]);
  const mineList = () => (readyValue(own()) ?? []).filter((t) => t.held && t.typed?.kind === "message").reverse();
  const making = useFailure();
  const done = async () => {
    const highlight = await making.attempt(n.act(make(o.kind, { in: props.place, props: { name: name().trim() }, readers: [`read@${props.place}`] })));
    if (!highlight.ok || highlight.made === undefined) return;
    for (const story of chosen()) {
      const out = await making.attempt(n.act(make("message", { in: highlight.made, relations: [{ rel: "includes", to: story }], readers: [`read@${highlight.made}`] })));
      if (!out.ok) return;
    }
    props.onClose();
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
          <For each={mineList()} fallback={<li class="empty">You have no stories to add.</li>}>
            {(s) => (
              <li>
                <button type="button" class="highlight-new-story" aria-pressed={chosen().includes(s.id)} onClick={() => { setChosen(chosen().includes(s.id) ? chosen().filter((x) => x !== s.id) : [...chosen(), s.id]); }}>
                  <Show when={n.picture(s)} fallback={<span class="highlight-new-words">{textOf(s)}</span>}>
                    {(src) => <img src={src()} alt={textOf(s)} />}
                  </Show>
                  <span class="highlight-new-check" aria-hidden="true" />
                </button>
              </li>
            )}
          </For>
        </ul>
        <Failed reason={making.failed()} />
        <footer class="highlight-new-foot">
          <button type="button" class="highlight-new-done" disabled={chosen().length === 0} onClick={() => void done()}>
            Done
          </button>
        </footer>
      </Show>
    </Modal>
  );
}
