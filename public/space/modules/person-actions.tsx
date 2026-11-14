/**
 * What the viewer can do about another person: bundles of independent primitives, named by the
 * composition, each with its inverse, so a platform's Mute, Block and Restrict are data (FEATURES.md
 * 2.2's table). Placed in the layout it acts on the person whose space is shown (a profile); placed
 * inside items, on each item's author.
 *
 * Primitives:
 * - `mute`: their items are marked muted for the viewer alone (the viewer's `mute` setting); each
 *   site hides or folds them.
 * - `quiet`: no notices from them (the viewer's `quiet` setting).
 * - `restrict`: the viewer's being relates to them by `restricts`; what they put in the viewer's
 *   things is shown only to them and the viewer.
 * - `deny`: the core's deny on each of the viewer's own places (their posts, follows, stories,
 *   gallery), so the relay serves them none of it and they can't write there; its inverse grants
 *   read back. A place anyone may read stays readable to them (FEATURES AG-19).
 */
import { createSignal, For, Show, type JSX } from "solid-js";
import type { Action, Json, Outcome } from "../../../src/actions.ts";
import { createMenu } from "../../menu.ts";
import { Failed, useFailure, type Answered } from "../../failure.tsx";
import { Bad, opt, options, type Obj } from "../options.ts";
import type { Thing } from "../../things.ts";

export const PRIMITIVES = ["mute", "quiet", "restrict", "deny"] as const;
export type Primitive = (typeof PRIMITIVES)[number];

/** One action on a person, and the label of taking it back; `{name}` is their name. */
export interface Bundle {
  label: string;
  undo: string;
  does: Primitive[];
}

const MUTE_AND_BLOCK: Bundle[] = [
  { label: "Mute {name}", undo: "Unmute {name}", does: ["mute"] },
  { label: "Block {name}", undo: "Unblock {name}", does: ["mute", "quiet", "deny"] },
];

function bundles(v: Json | undefined): Bundle[] {
  if (v === undefined) return MUTE_AND_BLOCK;
  if (!Array.isArray(v)) throw new Bad("actions must be a list");
  return v.map((b, i) => {
    if (typeof b !== "object" || b === null || Array.isArray(b)) throw new Bad(`action ${String(i)} isn't an object`);
    const does = Array.isArray(b.does) ? b.does : [];
    const bad = does.find((d) => !(PRIMITIVES as readonly Json[]).includes(d));
    if (bad !== undefined) throw new Bad(`${JSON.stringify(bad)} isn't one of ${PRIMITIVES.join(", ")}`);
    if (typeof b.label !== "string" || does.length === 0) throw new Bad(`action ${String(i)} needs a label and what it does`);
    return { label: b.label, undo: typeof b.undo === "string" ? b.undo : `Un${b.label.toLowerCase()}`, does: does as Primitive[] };
  });
}

export const personActionsOptions = options({
  label: opt.text("More"),
  actions: opt.json<Bundle[]>(MUTE_AND_BLOCK.map((b) => ({ label: b.label, undo: b.undo, does: b.does })), bundles),
});

export type PersonActionsOptions = ReturnType<typeof personActionsOptions.decode>;
export const decodePersonActions = (o: Obj): PersonActionsOptions => personActionsOptions.decode(o);

export interface PersonActionsNeeds {
  me: () => string;
  /** The person whose space is shown, if it is a person's and not the viewer's. */
  shownPerson: () => { id: string; name: string } | null;
  /** The viewer's settings by key (`mute`, `quiet`). */
  setting: (key: string) => { get: () => Json | undefined; set: (v: Json) => Promise<Answered> };
  /** Whom the viewer's being restricts now. */
  restricted: () => readonly string[];
  /** The viewer's own places a deny covers. */
  places: () => readonly string[];
  act: (action: Action) => Promise<Outcome>;
  /** What other parts offer in an item's menu (pinning it), drawn before the actions on its author; the menu is offered on the viewer's own items when there are any. */
  more: (item: Thing) => readonly { label: string; run: () => Promise<Outcome> }[];
  /** What other parts offer in the menu on the person shown (adding them to lists), drawn before the actions. */
  personMore: (who: { id: string; name: string }) => readonly { label: string; run: () => Promise<Outcome> }[];
  icon: (meaning: string, label?: string) => JSX.Element;
}

const listOf = (v: Json | undefined): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);

/** Whether a bundle is in force for `who`: every primitive of it that can be read back is. */
export function inForce(b: Bundle, n: PersonActionsNeeds, who: string): boolean {
  return b.does.every((p) => (p === "mute" || p === "quiet" ? listOf(n.setting(p).get()).includes(who) : p === "restrict" ? n.restricted().includes(who) : true)) && b.does.some((p) => p !== "deny");
}

/** The acts of each primitive, done or undone, in order; the first refusal stops the rest. */
export async function run(b: Bundle, n: PersonActionsNeeds, who: string, undo: boolean): Promise<Outcome> {
  for (const p of b.does) {
    let out: Outcome | Answered;
    if (p === "mute" || p === "quiet") {
      const s = n.setting(p);
      const now = listOf(s.get()).filter((x) => x !== who);
      out = await s.set(undo ? now : [...now, who]);
    } else if (p === "restrict") out = await n.act({ do: undo ? "unrelate" : "relate", scope: n.me(), rel: "restricts", to: who });
    else {
      out = { ok: true };
      for (const place of n.places()) {
        out = await n.act(undo ? { do: "grant", scope: place, principal: who, role: "read", until: null } : { do: "revoke", scope: place, principal: who, role: "read", deny: true });
        if (!out.ok) break;
      }
    }
    if (!out.ok) return { ok: false, reason: "reason" in out ? out.reason : "That didn't work." };
  }
  return { ok: true };
}

export function personActions(o: PersonActionsOptions, n: PersonActionsNeeds) {
  return {
    draw: () => <Show when={n.shownPerson()}>{(p) => <Menu o={o} n={n} who={p()} more={n.personMore(p())} />}</Show>,
    item: (item: Thing, depth: number) => {
      const by = item.owner;
      if (depth > 0 || by === undefined) return null;
      const more = () => n.more(item);
      return by.id === n.me() && more().length === 0 ? null : <Menu o={o} n={n} who={by.id === n.me() ? null : { id: by.id, name: by.name }} more={more()} />;
    },
  };
}

function Menu(props: { o: PersonActionsOptions; n: PersonActionsNeeds; who: { id: string; name: string } | null; more: readonly { label: string; run: () => Promise<Outcome> }[] }) {
  const { o, n } = props;
  const menu = createMenu<HTMLButtonElement, HTMLDivElement>();
  const doing = useFailure();
  const [said, setSaid] = createSignal<string | null>(null);
  const name = (s: string) => s.replaceAll("{name}", props.who?.name ?? "");
  return (
    <span class="person-actions">
      <button ref={menu.button} type="button" class="person-actions-open" aria-haspopup="menu" aria-expanded={menu.open()} onClick={() => { menu.toggle(); }}>
        {n.icon("more", o.label)}
      </button>
      <div ref={menu.panel} class="person-actions-menu" popover="manual" role="menu" aria-label={o.label}>
        <Show when={menu.open()}>
          <For each={props.more}>
            {(m) => (
              <button type="button" role="menuitem" class="person-action" data-more="" onClick={() => {
                void doing.attempt(m.run()).then((r) => {
                  if (r.ok) menu.set(false);
                });
              }}>
                {m.label}
              </button>
            )}
          </For>
          <For each={props.who === null ? [] : o.actions}>
            {(b) => {
              const who = props.who?.id ?? "";
              const on = () => inForce(b, n, who);
              return (
                <button type="button" role="menuitem" class="person-action" data-on={on() ? "" : undefined} onClick={() => {
                  const undo = on();
                  void doing.attempt(run(b, n, who, undo)).then((r) => {
                    if (r.ok) {
                      setSaid(name(undo ? `${b.undo}: done.` : `${b.label}: done.`));
                      menu.set(false);
                    }
                  });
                }}>
                  {name(on() ? b.undo : b.label)}
                </button>
              );
            }}
          </For>
          <Failed reason={doing.failed()} />
        </Show>
      </div>
      <Show when={said()}>{(s) => <span class="person-actions-said" role="status">{s()}</span>}</Show>
    </span>
  );
}
