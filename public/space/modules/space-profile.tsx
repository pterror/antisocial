/**
 * A member's profile for one space: a nickname in a server, a flair in a community. It is a profile
 * like any other (src/kinds.ts `profile`), `for` the space and born in it, so it reaches the space's
 * readers with its other items; the member presents it, and it names the member as its presenter.
 * Where it leaves a field empty, the member's profile for everywhere shows.
 */
import { For, Show, type JSX } from "solid-js";
import { presentProfile, profile } from "../../../src/inputs.ts";
import type { Action, Json, Outcome } from "../../../src/actions.ts";
import { flairJson, type FlairColours } from "../../../src/kinds.ts";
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
  /** The backgrounds offered for a flair, as `#rrggbb`; none offers no colours. */
  colours: opt.texts([]),
  /** The text colours offered on a background: light, then dark. */
  light: opt.text("#ffffff"),
  dark: opt.text("#1a1a1a"),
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
  const colours = (): FlairColours | null => {
    const m = n.mine();
    return m?.typed?.kind === "profile" ? (m.typed.fields.flairColours ?? null) : null;
  };
  const stored = (f: SpaceProfileField, value: string): Json => (f === "flair" && value !== "" ? flairJson(value, colours()) : value);
  const recolour = (c: FlairColours | null) => {
    if (held("flair") === "") return;
    void saving.attempt(save("flair", flairJson(held("flair"), c)));
  };
  const save = async (f: SpaceProfileField, value: Json): Promise<Outcome> => {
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
              <input value={held(f)} maxLength={32} onChange={(e) => { const value = e.currentTarget.value.trim(); void saveField(saving.attempt, () => save(f, stored(f, value)), e.currentTarget, () => held(f)); }} />
            </label>
          )}
        </For>
        <Show when={o.fields.includes("flair") && o.colours.length > 0 && held("flair") !== ""}>
          <div class="space-profile-flair">
            <span class="space-profile-flair-preview byline-flair" data-coloured={colours() === null ? undefined : ""} style={colours() === null ? undefined : { "--flair-bg": colours()?.background, "--flair-ink": colours()?.color }}>
              {held("flair")}
            </span>
            <span class="post-flair-colours" role="radiogroup" aria-label="Flair background">
              <button type="button" role="radio" class="post-flair-swatch" data-none="" aria-checked={colours() === null} aria-label="No colour" onClick={() => { recolour(null); }} />
              <For each={o.colours}>
                {(c) => <button type="button" role="radio" class="post-flair-swatch" style={{ "--swatch": c }} aria-checked={colours()?.background === c} aria-label={c} onClick={() => { recolour({ background: c, color: colours()?.color ?? o.light }); }} />}
              </For>
            </span>
            <Show when={colours()}>
              {(c) => (
                <span class="post-flair-ink" role="radiogroup" aria-label="Flair text">
                  <button type="button" role="radio" aria-checked={c().color === o.light} onClick={() => { recolour({ background: c().background, color: o.light }); }}>
                    Light text
                  </button>
                  <button type="button" role="radio" aria-checked={c().color === o.dark} onClick={() => { recolour({ background: c().background, color: o.dark }); }}>
                    Dark text
                  </button>
                </span>
              )}
            </Show>
          </div>
        </Show>
        <Failed reason={saving.failed()} />
        <button type="button" class="close" aria-label="Close" onClick={() => { n.close(); }}>
          {n.icon("close")}
        </button>
      </form>
    </Modal>
  );
}
