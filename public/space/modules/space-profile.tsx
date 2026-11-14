/**
 * A member's own profile in one space, over their being's: a nickname in a server, a flair in a
 * community. It is a thing the member makes and owns (kind `overlay`, `of` the space), born in the
 * space, so it reaches the space's readers with its other items. Being the member's own, nobody else
 * can set it. Everywhere else, and where a field is left empty, their being's profile shows.
 */
import { For, Show, type JSX } from "solid-js";
import { make } from "../../../src/inputs.ts";
import type { Action, Outcome } from "../../../src/actions.ts";
import type { Thing } from "../../things.ts";
import { Modal } from "../surface.tsx";
import { Failed, saveField, useFailure } from "../../failure.tsx";
import { opt, options, type Obj } from "../options.ts";

/** The fields a space's profile may carry, and what each is called for people. */
export const OVERLAY_FIELDS = { name: "Nickname", pronouns: "Pronouns", flair: "Flair" } as const;
export type OverlayField = keyof typeof OVERLAY_FIELDS;

export const spaceProfileOptions = options({
  title: opt.text("Profile here"),
  fields: opt.choices(Object.keys(OVERLAY_FIELDS) as OverlayField[], ["name"]),
});

export type SpaceProfileOptions = ReturnType<typeof spaceProfileOptions.decode>;

export const decodeSpaceProfile = (o: Obj): SpaceProfileOptions => spaceProfileOptions.decode(o);

export interface SpaceProfileNeeds {
  space: () => { id: string; name: string };
  /** The viewer's own overlay for this space, if they've made one. */
  mine: () => Thing | null;
  act: (action: Action) => Promise<Outcome>;
  isOpen: () => boolean;
  close: () => void;
  icon: (meaning: string, label?: string) => JSX.Element;
}

export function spaceProfile(o: SpaceProfileOptions, n: SpaceProfileNeeds) {
  return {
    draw: () => (
      <Show when={n.isOpen()}>
        <SpaceProfile o={o} n={n} />
      </Show>
    ),
  };
}

/** Members' overlay fields for `space`, by member, from the space's items: an overlay names only the being that made it. */
export function overlaysIn(space: string, related: readonly Thing[]): ReadonlyMap<string, Readonly<Record<string, string>>> {
  const out = new Map<string, Readonly<Record<string, string>>>();
  for (const t of related) {
    const who = t.owner?.id;
    if (t.typed?.kind === "overlay" && t.typed.of === space && who !== undefined) out.set(who, t.typed.fields);
  }
  return out;
}

function SpaceProfile(props: { o: SpaceProfileOptions; n: SpaceProfileNeeds }) {
  const { o, n } = props;
  const saving = useFailure();
  const held = (f: OverlayField) => {
    const m = n.mine();
    return m?.typed?.kind === "overlay" ? (m.typed.fields[f] ?? "") : "";
  };
  const save = (f: OverlayField, value: string): Promise<Outcome> => {
    const m = n.mine();
    const space = n.space().id;
    return m === null ? n.act(make("overlay", { in: space, props: { of: space, [f]: value }, readers: [`read@${space}`] })) : n.act({ do: "set", scope: m.id, prop: f, value });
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
              <span class="identity-label">{OVERLAY_FIELDS[f]}</span>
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
