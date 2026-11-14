/**
 * Moderating a space's members: a list of the people in it, each with the space's own actions. An
 * action is a bundle of independent primitives, named by the composition: Roomful's Kick is
 * `revoke-membership`, its Ban is that and `deny`; another platform names other bundles over the
 * same primitives (FEATURES.md 2.12). Each primitive is one or more of the core's own acts, made
 * as the viewer, and the core decides whether they may. A bundle may ask for confirmation first.
 *
 * Primitives:
 * - `revoke-membership`: take away write, then read (the roles that make someone a member), without
 *   denying them, so an invite lets them back.
 * - `revoke-roles`: take away every other role they hold here (mod, admin).
 * - `deny`: a ban, the core's deny of every role, which no invite or grant overrides.
 */
import { createSignal, For, Show, type JSX } from "solid-js";
import type { Json } from "../../../src/actions.ts";
import type { Action, Outcome } from "../../../src/actions.ts";
import { Modal } from "../surface.tsx";
import { Failed, Said, useFailure } from "../../failure.tsx";
import { Bad, opt, options, type Obj } from "../options.ts";
import type { Question } from "../../confirm.tsx";

export const PRIMITIVES = ["revoke-membership", "revoke-roles", "deny"] as const;
export type Primitive = (typeof PRIMITIVES)[number];

/** One of the space's moderation actions. `{name}` in `ask` and `done` is the member's name. */
export interface Bundle {
  label: string;
  does: Primitive[];
  /** Asked before it goes ahead, if set; needs a `confirm` module in the composition to be asked. */
  ask: string | null;
  done: string;
}

const MEMBERSHIP = ["write", "read"] as const;

function bundles(v: Json | undefined): Bundle[] {
  if (v === undefined) return [KICK];
  if (!Array.isArray(v)) throw new Bad("actions must be a list");
  return v.map((b, i) => {
    if (typeof b !== "object" || b === null || Array.isArray(b)) throw new Bad(`action ${String(i)} isn't an object`);
    const does = Array.isArray(b.does) ? b.does : [];
    const bad = does.find((d) => !(PRIMITIVES as readonly Json[]).includes(d));
    if (bad !== undefined) throw new Bad(`${JSON.stringify(bad)} isn't one of ${PRIMITIVES.join(", ")}`);
    if (typeof b.label !== "string" || does.length === 0) throw new Bad(`action ${String(i)} needs a label and what it does`);
    return { label: b.label, does: does as Primitive[], ask: typeof b.ask === "string" ? b.ask : null, done: typeof b.done === "string" ? b.done : `${b.label}: done for {name}.` };
  });
}

const KICK: Bundle = { label: "Remove", does: ["revoke-membership"], ask: null, done: "Removed {name}. A new invite lets them back." };

export const moderationOptions = options({
  /** The dialog's name, after which comes the space's: "Remove people from". */
  title: opt.text("Remove people from"),
  actions: opt.json<Bundle[]>([{ label: KICK.label, does: KICK.does, done: KICK.done }], bundles),
});

export type ModerationOptions = ReturnType<typeof moderationOptions.decode>;

export const decodeModeration = (o: Obj): ModerationOptions => moderationOptions.decode(o);

export interface ModerationNeeds {
  /** The space's members other than the viewer, with the roles each holds here. */
  members: () => { id: string; name: string; roles: readonly string[] }[];
  space: () => string;
  act: (action: Action) => Promise<Outcome>;
  /** The roles a member still holds here, read afresh after acting. */
  rolesOf: (member: string) => Promise<readonly string[]>;
  /** Asks before going ahead, where the composition has a confirmation; null goes ahead. */
  confirm: ((q: Question) => Promise<boolean>) | null;
  name: () => string;
  isOpen: () => boolean;
  close: () => void;
  icon: (meaning: string, label?: string) => JSX.Element;
}

export function moderation(o: ModerationOptions, n: ModerationNeeds) {
  return {
    draw: () => (
      <Show when={n.isOpen()}>
        <Moderating o={o} n={n} />
      </Show>
    ),
  };
}

/** The acts one primitive is, for one member, in the order they're made. */
function actsOf(p: Primitive, scope: string, member: { id: string; roles: readonly string[] }): Action[] {
  const revoke = (role: string, deny: boolean): Action => ({ do: "revoke", scope, principal: member.id, role, deny });
  switch (p) {
    case "revoke-membership":
      return MEMBERSHIP.filter((r) => member.roles.includes(r)).map((r) => revoke(r, false));
    case "revoke-roles":
      return member.roles.filter((r) => !(MEMBERSHIP as readonly string[]).includes(r)).map((r) => revoke(r, false));
    case "deny":
      return [revoke("*", true)];
  }
}

const fill = (text: string, name: string) => text.replaceAll("{name}", name);

function Moderating(props: { o: ModerationOptions; n: ModerationNeeds }) {
  const { o, n } = props;
  const [said, setSaid] = createSignal<{ who: string; text: string } | null>(null);
  const acting = useFailure();
  const [tried, setTried] = createSignal<string | null>(null);
  const run = async (b: Bundle, m: { id: string; name: string; roles: readonly string[] }) => {
    if (b.ask !== null && n.confirm !== null && !(await n.confirm({ title: `${b.label} ${m.name}?`, body: fill(b.ask, m.name), yes: b.label, grave: b.does.includes("deny") }))) return;
    setTried(m.id);
    setSaid({ who: m.id, text: `${b.label}…` });
    const scope = n.space();
    const acts = b.does.flatMap((p) => actsOf(p, scope, m));
    const outcome = await acting.attempt(
      (async () => {
        for (const a of acts) {
          const r = await n.act(a);
          if (!r.ok) return r;
        }
        return { ok: true as const };
      })(),
    );
    if (!outcome.ok) {
      setSaid(null);
      return;
    }
    const kept = (await n.rolesOf(m.id)).filter((r) => !b.does.includes("deny") || r !== "*");
    const extra = kept.length === 0 || b.does.includes("deny") ? "" : ` They still hold ${kept.join(", ")} here.`;
    setSaid({ who: m.id, text: `${fill(b.done, m.name)}${extra}` });
  };
  return (
    <Modal label={`${o.title} ${n.name()}`} class="remove-people-dialog" onClose={n.close}>
      <div class="remove-people-body">
        <h2>
          {o.title} {n.name()}
        </h2>
        <Show when={n.members().length === 0}>
          <p class="empty">Nobody else is a member.</p>
        </Show>
        <ul class="remove-people-list">
          <For each={n.members()}>
            {(m) => (
              <li data-member={m.name}>
                <span>{m.name}</span>
                <For each={o.actions}>
                  {(b) => (
                    <button type="button" data-does={b.does.join(" ")} onClick={() => void run(b, m)}>
                      {b.label}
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
        <button type="button" class="close" aria-label="Close" onClick={() => { n.close(); }}>
          {n.icon("close")}
        </button>
      </div>
    </Modal>
  );
}
