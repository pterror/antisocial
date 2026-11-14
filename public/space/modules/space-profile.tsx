/**
 * A member's profile for one space: a nickname in a server, a flair in a community. It is a profile
 * like any other (src/kinds.ts `profile`), `for` the space and born in it, so it reaches the space's
 * readers with its other items; the member presents it, and it names the member as its presenter.
 * Where it leaves a field empty, the member's profile for everywhere shows.
 */
import { For, Show, type JSX } from "solid-js";
import { presentProfile, profile } from "../../../src/inputs.ts";
import type { Action, Outcome } from "../../../src/actions.ts";
import type { Thing } from "../../things.ts";
import { Modal } from "../surface.tsx";
import { Failed, saveField, useFailure } from "../../failure.tsx";
import { opt, options, type Obj } from "../options.ts";

/** The fields a space's profile may carry, and what each is called for people. */
export const SPACE_PROFILE_FIELDS = { name: "Nickname", pronouns: "Pronouns", flair: "Flair" } as const;
export type SpaceProfileField = keyof typeof SPACE_PROFILE_FIELDS;

export const spaceProfileOptions = options({
  title: opt.text("Profile here"),
  fields: opt.choices(Object.keys(SPACE_PROFILE_FIELDS) as SpaceProfileField[], ["name"]),
  /** Drawn as this button where it's placed, opening it, if set; else something else opens it (a space's menu). */
  button: opt.textOrNone(),
});

export type SpaceProfileOptions = ReturnType<typeof spaceProfileOptions.decode>;

export const decodeSpaceProfile = (o: Obj): SpaceProfileOptions => spaceProfileOptions.decode(o);

export interface SpaceProfileNeeds {
  space: () => { id: string; name: string };
  me: () => string;
  /** The viewer's own profile for this space, if they present one. */
  mine: () => Thing | null;
  act: (action: Action) => Promise<Outcome>;
  isOpen: () => boolean;
  open: () => void;
  close: () => void;
  icon: (meaning: string, label?: string) => JSX.Element;
}

export function spaceProfile(o: SpaceProfileOptions, n: SpaceProfileNeeds) {
  return {
    draw: () => (
      <>
        <Show when={o.button}>
          {(label) => (
            <button type="button" class="space-profile-open" onClick={() => { n.open(); }}>
              {label()}
            </button>
          )}
        </Show>
        <Show when={n.isOpen()}>
          <SpaceProfile o={o} n={n} />
        </Show>
      </>
    ),
  };
}

function SpaceProfile(props: { o: SpaceProfileOptions; n: SpaceProfileNeeds }) {
  const { o, n } = props;
  const saving = useFailure();
  const held = (f: SpaceProfileField) => {
    const m = n.mine();
    return m?.typed?.kind === "profile" ? m.typed.fields[f] : "";
  };
  const save = async (f: SpaceProfileField, value: string): Promise<Outcome> => {
    const m = n.mine();
    if (m !== null) return n.act({ do: "set", scope: m.id, prop: f, value });
    const space = n.space().id;
    const made = await n.act(profile(n.me(), space, { [f]: value }, space));
    if (!made.ok) return made;
    if (made.made === undefined) return { ok: false, reason: "The node made no profile." };
    return n.act(presentProfile(n.me(), made.made));
  };
  return (
    <Modal label={`${o.title}: ${n.space().name}`} class="space-profile-dialog" onClose={n.close}>
      <form class="space-profile" onSubmit={(e) => { e.preventDefault(); }}>
        <h2>
          {o.title} <span class="space-profile-space">{n.space().name}</span>
        </h2>
        <p class="space-profile-note">Shown in place of your own here only. Leave a field empty to show your own.</p>
        <For each={o.fields}>
          {(f) => (
            <label class="identity-field" data-field={f}>
              <span class="identity-label">{SPACE_PROFILE_FIELDS[f]}</span>
              <input value={held(f)} maxLength={32} onChange={(e) => { const value = e.currentTarget.value.trim(); void saveField(saving.attempt, () => save(f, value), e.currentTarget, () => held(f)); }} />
            </label>
          )}
        </For>
        <Failed reason={saving.failed()} />
        <button type="button" class="close" aria-label="Close" onClick={() => { n.close(); }}>
          {n.icon("close")}
        </button>
      </form>
    </Modal>
  );
}
