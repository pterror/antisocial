/**
 * What a newcomer meets on joining a space, as Discord's server onboarding has it: its questions,
 * each option a card, then its rules to agree to, then into the space; and a Channels & Roles button
 * to answer again later. Answering makes the member's own answers (src/onboarding.ts): a thing only
 * they and the space's admins read, which the space relates to by `answered` so it can be found.
 *
 * What the answers do is read from them by whoever acts on them: the channels a member sees follow
 * from their own answers (the wiring hands the channel list what to leave out), and the roles they
 * name are granted by a program holding an admin's being, since a member can't grant themselves a
 * role. Admins don't meet it: they make it.
 */
import { createSignal, For, Show, type JSX } from "solid-js";
import type { Action, Outcome } from "../../../src/actions.ts";
import { make } from "../../../src/inputs.ts";
import { ANSWERS, answersProps, type Answers, type Onboarding, type Prompt } from "../../../src/onboarding.ts";
import { Failed, useFailure } from "../../failure.tsx";
import { opt, options, type Obj } from "../options.ts";
import { Modal } from "../surface.tsx";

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
  /** The relation from the space to a member's answers. */
  rel: opt.text("answered"),
});

export type OnboardingOptions = ReturnType<typeof onboardingOptions.decode>;
export const decodeOnboarding = (o: Obj): OnboardingOptions => onboardingOptions.decode(o);

export interface OnboardingNeeds {
  /** The space's onboarding, where an admin made one. */
  onboarding: () => Onboarding | null;
  /** The viewer's latest answers to it, if they gave any. */
  mine: () => Answers | null;
  /** Whether the viewer is a member here, and whether they make it rather than meet it (an admin). */
  member: () => boolean;
  admin: () => boolean;
  space: () => { id: string; name: string };
  me: () => string;
  act: (action: Action) => Promise<Outcome>;
  now: () => number;
  icon: (meaning: string, label?: string) => JSX.Element;
}

export function onboarding(o: OnboardingOptions, n: OnboardingNeeds) {
  return { draw: () => <Joining o={o} n={n} /> };
}

/** Makes the viewer's answers and relates the space to them; refused, the space keeps none of it. */
export async function answer(o: OnboardingOptions, n: Pick<OnboardingNeeds, "act" | "space" | "me" | "now">, onboarding: Onboarding, chosen: readonly string[], agreed: boolean): Promise<Outcome> {
  const space = n.space().id;
  const made = await n.act(make(ANSWERS, { in: null, props: answersProps(onboarding, chosen, agreed, n.now()), readers: [n.me(), `admin@${space}`], writers: [n.me()] }));
  if (!made.ok || made.made === undefined) return made.ok ? { ok: false, reason: "the answers weren't made" } : made;
  return n.act({ do: "relate", scope: space, rel: o.rel, to: made.made });
}

function Joining(props: { o: OnboardingOptions; n: OnboardingNeeds }) {
  const { o, n } = props;
  const [again, setAgain] = createSignal(false);
  const live = () => {
    const ob = n.onboarding();
    return ob !== null && ob.enabled && n.member() ? ob : null;
  };
  const meeting = () => {
    const ob = live();
    return ob !== null && !n.admin() && n.mine() === null ? ob : null;
  };
  return (
    <div class="onboarding">
      <Show when={live() !== null && o.button !== ""}>
        <button type="button" class="onboarding-open" onClick={() => setAgain(true)}>
          {n.icon("list")} {o.button}
        </button>
      </Show>
      <Show when={meeting() ?? (again() ? live() : null)} keyed>
        {(ob) => <Flow o={o} n={n} ob={ob} first={meeting() !== null} close={() => setAgain(false)} />}
      </Show>
    </div>
  );
}

/** The pages: each question asked here, then the rules where there are some and they aren't agreed to yet. */
function Flow(props: { o: OnboardingOptions; n: OnboardingNeeds; ob: Onboarding; first: boolean; close: () => void }) {
  const { o, n } = props;
  const prompts = () => props.ob.prompts.filter((p) => props.first ? p.inOnboarding : true);
  const rules = () => props.ob.rules.length > 0 && n.mine()?.agreed !== true;
  const pages = () => prompts().length + (rules() ? 1 : 0);
  const [page, setPage] = createSignal(0);
  const [chosen, setChosen] = createSignal<readonly string[]>(n.mine()?.chosen ?? []);
  const [agreed, setAgreed] = createSignal(n.mine()?.agreed === true);
  const sending = useFailure();
  const prompt = (): Prompt | undefined => prompts()[page()];
  const picked = (p: Prompt) => p.options.filter((x) => chosen().includes(x.id));
  const toggle = (p: Prompt, id: string) => {
    const others = chosen().filter((c) => !p.options.some((x) => x.id === c));
    const here = picked(p).map((x) => x.id);
    const next = here.includes(id) ? here.filter((x) => x !== id) : p.single ? [id] : [...here, id];
    setChosen([...others, ...next]);
  };
  const blocked = () => {
    const p = prompt();
    if (p !== undefined) return p.required && picked(p).length === 0;
    return !agreed();
  };
  const last = () => page() >= pages() - 1;
  const skippable = () => {
    const p = prompt();
    return p !== undefined && !p.required && picked(p).length === 0 && !last();
  };
  const done = async () => {
    const out = await sending.attempt(answer(o, n, props.ob, chosen(), agreed() || props.ob.rules.length === 0));
    if (out.ok) props.close();
  };
  return (
    <Modal label={o.welcome.replace("{name}", n.space().name)} class="onboarding-flow" onClose={() => { if (!props.first) props.close(); }}>
      <header class="onboarding-head">
        <Show when={props.first && page() === 0}>
          <h1 class="onboarding-welcome">{o.welcome.replace("{name}", n.space().name)}</h1>
          <Show when={props.ob.welcome !== ""}>
            <p class="onboarding-welcome-text">{props.ob.welcome}</p>
          </Show>
        </Show>
        <Show when={pages() > 1}>
          <ol class="onboarding-steps" aria-label="Steps">
            <For each={Array.from({ length: pages() })}>{(_, i) => <li data-state={i() < page() ? "done" : i() === page() ? "current" : undefined} />}</For>
          </ol>
        </Show>
        <Show when={!props.first}>
          <button type="button" class="close" onClick={props.close}>
            {n.icon("close", "Close")}
          </button>
        </Show>
      </header>
      <div class="onboarding-body">
        <Show
          when={prompt()}
          fallback={
            <Show when={rules()}>
              <section class="onboarding-rules" aria-labelledby="onboarding-rules-title">
                <h2 id="onboarding-rules-title" class="onboarding-question">{o.rulesTitle}</h2>
                <ol class="onboarding-rules-list">
                  <For each={props.ob.rules}>{(r) => <li>{r}</li>}</For>
                </ol>
                <label class="onboarding-agree">
                  <input type="checkbox" checked={agreed()} onChange={(e) => { setAgreed(e.currentTarget.checked); }} /> {o.agree}
                </label>
              </section>
            </Show>
          }
        >
          {(p) => (
            <section class="onboarding-prompt" aria-label={p().title}>
              <h2 class="onboarding-question">{p().title}</h2>
              <p class="onboarding-hint">{p().single ? "Choose one" : "Choose any that apply"}{p().required ? "" : " (optional)"}</p>
              <ul class="onboarding-options" aria-label={p().title}>
                <For each={p().options}>
                  {(x) => (
                    <li>
                      <button type="button" class="onboarding-option" data-option={x.id} aria-pressed={chosen().includes(x.id)} onClick={() => { toggle(p(), x.id); }}>
                        <Show when={x.emoji !== ""}>
                          <span class="onboarding-emoji" aria-hidden="true">{x.emoji}</span>
                        </Show>
                        <span class="onboarding-option-words">
                          <span class="onboarding-option-title">{x.title}</span>
                          <Show when={x.description !== ""}>
                            <span class="onboarding-option-description">{x.description}</span>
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
