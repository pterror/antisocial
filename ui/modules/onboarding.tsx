/**
 * What a newcomer meets on joining a space, as Discord's server onboarding has it: its questions,
 * each answer a card, then its rules to agree to, then into the space; and a Channels & Roles button
 * to answer again later. Whoever may change the space doesn't meet it: they make it.
 */
import { createSignal, For, Show, type JSX } from "solid-js";
import type { Key } from "../../client/index.ts";
import { Failed, useFailure, type Answered } from "../../public/failure.tsx";
import { opt, options } from "../../public/space/options.ts";
import { Modal } from "../../public/space/surface.tsx";

export const onboardingOptions = options({
  /** The button opening the questions again; empty, none. */
  button: opt.text("Channels & Roles"),
  /** Over the first page; `{name}` is the space's. */
  welcome: opt.text("Welcome to {name}!"),
  rulesTitle: opt.text("Read and agree to the server rules"),
  agree: opt.text("I have read and agree to the rules"),
  skip: opt.text("Skip"),
  next: opt.text("Next"),
  finish: opt.text("Finish"),
});

export type OnboardingOptions = ReturnType<typeof onboardingOptions.decode>;

export interface Ask {
  id: Key;
  title: string;
  /** One answer, rather than any number. */
  single: boolean;
  required: boolean;
  /** Asked on joining, and not only under the button. */
  first: boolean;
  options: readonly { id: Key; title: string; about: string; emoji: string; mine: boolean }[];
}

export interface Welcome {
  words: string;
  rules: readonly string[];
  /** Whether the viewer has been through it. */
  agreed: boolean;
  asks: readonly Ask[];
}

export interface OnboardingNeeds {
  /** What the space says to newcomers; null where it says nothing. */
  welcome: () => Welcome | null;
  member: () => boolean;
  /** Whether the viewer makes it rather than meets it. */
  keeper: () => boolean;
  space: () => string;
  /** Answers one question, with every answer chosen. */
  choose: (ask: Key, answers: readonly Key[]) => Promise<Answered>;
  /** Says the viewer has been through it, and agrees to the rules there are. */
  agree: () => Promise<Answered>;
  icon: (meaning: string, label?: string) => JSX.Element;
}

export function onboarding(o: OnboardingOptions, n: OnboardingNeeds) {
  return { draw: () => <Joining o={o} n={n} /> };
}

function Joining(props: { o: OnboardingOptions; n: OnboardingNeeds }) {
  const { o, n } = props;
  const [again, setAgain] = createSignal(false);
  const here = () => n.welcome() !== null && n.member();
  const meeting = () => here() && !n.keeper() && n.welcome()?.agreed === false;
  return (
    <div class="onboarding">
      <Show when={here() && o.button !== ""}>
        <button type="button" class="onboarding-open" onClick={() => setAgain(true)}>
          {n.icon("list")} {o.button}
        </button>
      </Show>
      <Show when={meeting() ? "first" : again() && here() ? "again" : null} keyed>
        {(when) => <Show when={n.welcome()}>{(w) => <Flow o={o} n={n} w={w()} first={when === "first"} close={() => setAgain(false)} />}</Show>}
      </Show>
    </div>
  );
}

/** The pages: each question asked here, then the rules where there are some and they aren't agreed to yet. */
function Flow(props: { o: OnboardingOptions; n: OnboardingNeeds; w: Welcome; first: boolean; close: () => void }) {
  const { o, n } = props;
  const asks = () => props.w.asks.filter((a) => !props.first || a.first);
  const rules = () => props.w.rules.length > 0 && !props.w.agreed;
  const pages = () => asks().length + (rules() ? 1 : 0);
  const [page, setPage] = createSignal(0);
  const before = new Set(props.w.asks.flatMap((a) => a.options.filter((x) => x.mine).map((x) => x.id)));
  const [chosen, setChosen] = createSignal<ReadonlySet<Key>>(before);
  const [agreed, setAgreed] = createSignal(false);
  const sending = useFailure();
  const ask = (): Ask | undefined => asks()[page()];
  const picked = (a: Ask) => a.options.filter((x) => chosen().has(x.id)).map((x) => x.id);
  const toggle = (a: Ask, id: Key) => {
    const next = new Set(chosen());
    if (a.single) for (const x of a.options) if (x.id !== id) next.delete(x.id);
    if (!next.delete(id)) next.add(id);
    setChosen(next);
  };
  const blocked = () => {
    const a = ask();
    return a === undefined ? rules() && !agreed() : a.required && picked(a).length === 0;
  };
  const last = () => page() >= pages() - 1;
  const skippable = () => {
    const a = ask();
    return a !== undefined && !a.required && picked(a).length === 0 && !last();
  };
  const finish = async (): Promise<Answered> => {
    for (const a of asks()) {
      if (a.options.every((x) => chosen().has(x.id) === before.has(x.id))) continue;
      const out = await n.choose(a.id, picked(a));
      if (!out.ok) return out;
    }
    // Last, since this is what ends it.
    return props.w.agreed ? { ok: true } : n.agree();
  };
  const done = async () => { if ((await sending.attempt(finish())).ok) props.close(); };
  const title = () => o.welcome.replace("{name}", n.space());
  return (
    <Modal label={title()} class="onboarding-flow" onClose={() => { if (!props.first) props.close(); }}>
      <header class="onboarding-head">
        <Show when={props.first && page() === 0}>
          <h1 class="onboarding-welcome">{title()}</h1>
          <Show when={props.w.words !== ""}>
            <p class="onboarding-welcome-text">{props.w.words}</p>
          </Show>
        </Show>
        <Show when={pages() > 1}>
          <ol class="onboarding-steps" aria-label="Steps">
            <For each={Array.from({ length: pages() })}>{(_, i) => <li data-state={i() < page() ? "done" : i() === page() ? "current" : undefined} />}</For>
          </ol>
        </Show>
        <Show when={!props.first}>
          <button type="button" class="close" onClick={() => { props.close(); }}>
            {n.icon("close", "Close")}
          </button>
        </Show>
      </header>
      <div class="onboarding-body">
        <Show
          when={ask()}
          fallback={
            <Show when={rules()}>
              <section class="onboarding-rules" aria-labelledby="onboarding-rules-title">
                <h2 id="onboarding-rules-title" class="onboarding-question">{o.rulesTitle}</h2>
                <ol class="onboarding-rules-list">
                  <For each={props.w.rules}>{(r) => <li>{r}</li>}</For>
                </ol>
                <label class="onboarding-agree">
                  <input type="checkbox" checked={agreed()} onChange={(e) => { setAgreed(e.currentTarget.checked); }} /> {o.agree}
                </label>
              </section>
            </Show>
          }
        >
          {(a) => (
            <section class="onboarding-prompt" aria-label={a().title}>
              <h2 class="onboarding-question">{a().title}</h2>
              <p class="onboarding-hint">{a().single ? "Choose one" : "Choose any that apply"}{a().required ? "" : " (optional)"}</p>
              <ul class="onboarding-options" aria-label={a().title}>
                <For each={a().options}>
                  {(x) => (
                    <li>
                      <button type="button" class="onboarding-option" data-option={x.id} aria-pressed={chosen().has(x.id)} onClick={() => { toggle(a(), x.id); }}>
                        <Show when={x.emoji !== ""}>
                          <span class="onboarding-emoji" aria-hidden="true">{x.emoji}</span>
                        </Show>
                        <span class="onboarding-option-words">
                          <span class="onboarding-option-title">{x.title}</span>
                          <Show when={x.about !== ""}>
                            <span class="onboarding-option-description">{x.about}</span>
                          </Show>
                        </span>
                      </button>
                    </li>
                  )}
                </For>
              </ul>
            </section>
          )}
        </Show>
      </div>
      <Failed reason={sending.failed()} />
      <footer class="onboarding-foot">
        <Show when={page() > 0}>
          <button type="button" class="onboarding-back" onClick={() => setPage(page() - 1)}>
            Back
          </button>
        </Show>
        <Show when={skippable()}>
          <button type="button" class="onboarding-skip" onClick={() => setPage(page() + 1)}>
            {o.skip}
          </button>
        </Show>
        <button type="button" class="primary onboarding-next" disabled={blocked()} onClick={() => { if (last()) void done(); else setPage(page() + 1); }}>
          {last() ? o.finish : o.next}
        </button>
      </footer>
    </Modal>
  );
}
