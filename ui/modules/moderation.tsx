/**
 * Sending a space's members away: a list of the people in it, each with the actions the composition
 * names, as a platform words them (Kick, Ban). An action may ask first.
 */
import { createSignal, For, Show, type JSX } from "solid-js";
import type { Json, Key } from "../../client/index.ts";
import type { Question } from "../../public/confirm.tsx";
import { Failed, Said, useFailure, type Answered } from "../../public/failure.tsx";
import { Bad, opt, options } from "../../public/space/options.ts";
import { Modal } from "../../public/space/surface.tsx";
import type { Shown } from "../people.ts";

/** `remove`: they're out, and can come back by a new invitation. `ban`: they can't. */
const DOES = ["remove", "ban"] as const;

/** `{name}` in `ask` and `done` is the member's. */
export interface Sanction {
  label: string;
  does: (typeof DOES)[number];
  /** Asked before it goes ahead, where the composition asks; null goes ahead. */
  ask: string | null;
  done: string;
}

const REMOVE = { label: "Remove", does: "remove", ask: null, done: "Removed {name}. A new invite lets them back." } as const;

function read(v: Json | undefined): Sanction[] {
  if (!Array.isArray(v)) throw new Bad("actions must be a list");
  return v.map((a, i) => {
    if (typeof a !== "object" || a === null || Array.isArray(a) || typeof a.label !== "string") throw new Bad(`action ${String(i)} needs a label`);
    const does = DOES.find((d) => d === a.does);
    if (does === undefined) throw new Bad(`action ${String(i)} has to do one of ${DOES.join(", ")}`);
    return { label: a.label, does, ask: typeof a.ask === "string" ? a.ask : null, done: typeof a.done === "string" ? a.done : `${a.label}: done for {name}.` };
  });
}

export const moderationOptions = options({
  /** The dialog's name, after which comes the space's: "Remove people from". */
  title: opt.text("Remove people from"),
  /** What it's called as a page of the space's settings, if it's one there. */
  page: opt.textOrNone(),
  actions: opt.json<Sanction[]>([REMOVE], read),
});

export type ModerationOptions = ReturnType<typeof moderationOptions.decode>;

export interface ModerationNeeds {
  /** Everyone in the space but the viewer. */
  members: () => readonly Shown[];
  sendAway: (person: Key, ban: boolean) => Promise<Answered>;
  confirm: ((q: Question) => Promise<boolean>) | null;
}

interface DialogNeeds extends ModerationNeeds {
  name: () => string;
  isOpen: () => boolean;
  close: () => void;
  icon: (meaning: string, label?: string) => JSX.Element;
}

export function moderation(o: ModerationOptions, n: DialogNeeds) {
  return { draw: () => <Show when={n.isOpen()}><Moderating o={o} n={n} /></Show> };
}

function Moderating(props: { o: ModerationOptions; n: DialogNeeds }) {
  const { o, n } = props;
  return (
    <Modal label={`${o.title} ${n.name()}`} class="remove-people-dialog" onClose={n.close}>
      <div class="remove-people-body">
        <h2>
          {o.title} {n.name()}
        </h2>
        <Members o={o} n={n} />
        <button type="button" class="close" aria-label="Close" onClick={() => { n.close(); }}>
          {n.icon("close")}
        </button>
      </div>
    </Modal>
  );
}

export function ModerationPage(props: { o: ModerationOptions; n: ModerationNeeds }) {
  return (
    <>
      <h1>{props.o.page}</h1>
      <Members o={props.o} n={props.n} />
    </>
  );
}

function Members(props: { o: ModerationOptions; n: ModerationNeeds }) {
  const { o, n } = props;
  const [said, setSaid] = createSignal<{ who: Key; text: string } | null>(null);
  const [tried, setTried] = createSignal<Key | null>(null);
  const acting = useFailure();
  const run = async (a: Sanction, m: Shown) => {
    const { id, name } = m;
    const fill = (text: string) => text.replaceAll("{name}", name);
    if (a.ask !== null && n.confirm !== null && !(await n.confirm({ title: `${a.label} ${name}?`, body: fill(a.ask), yes: a.label, grave: a.does === "ban" }))) return;
    setTried(id);
    const out = await acting.attempt(n.sendAway(id, a.does === "ban"));
    setSaid(out.ok ? { who: id, text: fill(a.done) } : null);
  };
  return (
    <>
      <ul class="remove-people-list">
        <For each={n.members()} fallback={<li class="empty">Nobody else is a member.</li>}>
          {(m) => (
            <li data-member={m.name}>
              <span>{m.name}</span>
              <For each={o.actions}>
                {(a) => (
                  <button type="button" data-does={a.does === "ban" ? "deny" : "remove"} onClick={() => void run(a, m)}>
                    {a.label}
                  </button>
                )}
              </For>
              <Show when={tried() === m.id}>
                <Failed reason={acting.failed()} />
              </Show>
            </li>
          )}
        </For>
      </ul>
      <Said text={said()?.text ?? null}>
        {(t) => (
          <p class="remove-people-note" data-said-for={said()?.who}>
            {t}
          </p>
        )}
      </Said>
    </>
  );
}
