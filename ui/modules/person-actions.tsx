/**
 * What the viewer can do about another person, as the composition names it, each with its way back.
 * Placed in the layout it's about the person whose space is shown (a profile); inside items, about
 * each item's author.
 */
import { createSignal, For, Show, untrack, type JSX } from "solid-js";
import type { Json, Key, Row } from "../../client/index.ts";
import { Failed, Said, useFailure, type Answered } from "../../public/failure.tsx";
import { createMenu } from "../../public/menu.ts";
import { Bad, opt, options } from "../../public/space/options.ts";
import type { Shown } from "../people.ts";

/**
 * - `mute`: what they make is folded away for the viewer, who isn't told of it.
 * - `restrict`: what they put in the viewer's things, only the two see until the viewer lets it stay.
 * - `block`: as `mute`, and they can't see or reach the viewer, nor be friends or follow either way.
 * - `block-apart`: as `block`, but in places both are in they still see what the viewer says there.
 */
export const DOES = ["mute", "restrict", "block", "block-apart"] as const;
export type Does = (typeof DOES)[number];

/** One action on a person, and the label of taking it back; `{name}` is their name. */
export interface PersonAction {
  label: string;
  undo: string;
  does: Does;
}

const USUAL: PersonAction[] = [
  { label: "Mute {name}", undo: "Unmute {name}", does: "mute" },
  { label: "Block {name}", undo: "Unblock {name}", does: "block" },
];

function read(v: Json | undefined): PersonAction[] {
  if (!Array.isArray(v)) throw new Bad("actions must be a list");
  return v.map((a, i) => {
    if (typeof a !== "object" || a === null || Array.isArray(a) || typeof a.label !== "string") throw new Bad(`action ${String(i)} needs a label`);
    const does = DOES.find((d) => d === a.does);
    if (does === undefined) throw new Bad(`action ${String(i)} has to do one of ${DOES.join(", ")}`);
    return { label: a.label, undo: typeof a.undo === "string" ? a.undo : `Undo ${a.label}`, does };
  });
}

export const personActionsOptions = options({
  label: opt.text("More"),
  actions: opt.json<PersonAction[]>(USUAL.map((a) => ({ ...a })), read),
});

export type PersonActionsOptions = ReturnType<typeof personActionsOptions.decode>;

/** Something else that can be done from the menu. */
export interface MoreAction {
  label: string;
  /** Whether the viewer may, where that has to be asked: asked while the menu is open. */
  may?: () => boolean;
  /** Asks them first, with the menu closed; on a no it isn't done. */
  ask?: () => Promise<boolean>;
  run: () => Promise<Answered>;
}

export interface PersonActionsNeeds {
  me: () => Key;
  who: (id: Key) => Shown;
  /** The person whose space is shown, if it's somebody else's. */
  shownPerson: () => Key | null;
  /** Whether the viewer has done this about somebody. */
  inForce: (does: Does, who: Key) => boolean;
  act: (does: Does, who: Key, yes: boolean) => Promise<Answered>;
  /** What other parts offer about an item, before the actions on its author. */
  more: (item: Row) => readonly MoreAction[];
  /** What other parts offer about the person shown. */
  personMore: (who: Key) => readonly MoreAction[];
  icon: (meaning: string, label?: string) => JSX.Element;
}

export function personActions(o: PersonActionsOptions, n: PersonActionsNeeds) {
  return {
    draw: () => <Show when={n.shownPerson()}>{(id) => <Menu o={o} n={n} who={id()} more={n.personMore(id())} />}</Show>,
    item: (item: Row) => {
      const by = () => { const a = item.item?.author; return a == null || a === n.me() ? null : a; };
      return <Show when={by() !== null || n.more(item).length > 0}><Menu o={o} n={n} who={by()} more={n.more(item)} about={`about:${item.thing}`} /></Show>;
    },
  };
}

function Menu(props: { o: PersonActionsOptions; n: PersonActionsNeeds; who: Key | null; more: readonly MoreAction[]; about?: string }) {
  const { o, n } = props;
  const menu = createMenu<HTMLButtonElement, HTMLDivElement>();
  // Kept by the item, whose menu is a new one when what was done to it is taken back.
  const doing = useFailure(untrack(() => props.about));
  const [said, setSaid] = createSignal<string | null>(null);
  const named = (s: string, who: Key) => s.replaceAll("{name}", n.who(who).name);
  const run = async (a: PersonAction, who: Key) => {
    const undo = n.inForce(a.does, who);
    if (!(await doing.attempt(n.act(a.does, who, !undo))).ok) return;
    setSaid(`${named(undo ? a.undo : a.label, who)}: done.`);
    menu.set(false);
  };
  const choose = async (m: MoreAction) => {
    if (m.ask !== undefined) {
      menu.set(false);
      if (!(await m.ask())) return;
    }
    if ((await doing.attempt(m.run())).ok) menu.set(false);
  };
  return (
    <span class="person-actions">
      <button ref={menu.button} type="button" class="person-actions-open" aria-haspopup="menu" aria-expanded={menu.open()} onClick={() => { menu.toggle(); }}>
        {n.icon("more", o.label)}
      </button>
      <div ref={menu.panel} class="person-actions-menu" popover="manual" role="menu" aria-label={o.label}>
        <Show when={menu.open()}>
          <For each={props.more}>
            {(m) => (
              <Show when={m.may?.() ?? true}>
                <button type="button" role="menuitem" class="person-action" data-more="" onClick={() => void choose(m)}>
                  {m.label}
                </button>
              </Show>
            )}
          </For>
          <Show when={props.who} keyed>
            {(who) => (
              <For each={o.actions}>
                {(a) => (
                  <button type="button" role="menuitem" class="person-action" data-on={n.inForce(a.does, who) ? "" : undefined} onClick={() => void run(a, who)}>
                    {named(n.inForce(a.does, who) ? a.undo : a.label, who)}
                  </button>
                )}
              </For>
            )}
          </Show>
          <Failed reason={doing.failed()} />
        </Show>
      </div>
      <Show when={!menu.open()}><Failed reason={doing.failed()} /></Show>
      <Said text={said()}>{(s) => <span class="person-actions-said">{s}</span>}</Said>
    </span>
  );
}
