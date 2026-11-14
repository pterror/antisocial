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
import { PROFILE_PICTURES } from "../../../src/kinds.ts";
import { Avatar } from "../../common.tsx";
import { PictureChooser, type PictureNeeds } from "../picture.tsx";

/** The fields a space's profile may carry, and what each is called for people. */
export const SPACE_PROFILE_FIELDS = { name: "Nickname", pronouns: "Pronouns", flair: "Flair" } as const;
export type SpaceProfileField = keyof typeof SPACE_PROFILE_FIELDS;

export const spaceProfileOptions = options({
  title: opt.text("Profile here"),
  fields: opt.choices(Object.keys(SPACE_PROFILE_FIELDS) as SpaceProfileField[], ["name"]),
  /** Drawn as this button where it's placed, opening it, if set; else something else opens it (a space's menu). */
  button: opt.textOrNone(),
  /** The pictures a profile here may carry (a server avatar), shown in place of one's own. */
  pictures: opt.choices(PROFILE_PICTURES, []),
  crop: opt.bool(true),
  /** The backgrounds offered for a flair, as `#rrggbb`; none offers no colours. */
  colours: opt.texts([]),
  /** The text colours offered on a background: light, then dark. */
  light: opt.text("#ffffff"),
  dark: opt.text("#1a1a1a"),
});

export type SpaceProfileOptions = ReturnType<typeof spaceProfileOptions.decode>;

export const decodeSpaceProfile = (o: Obj): SpaceProfileOptions => spaceProfileOptions.decode(o);

export interface SpaceProfileNeeds extends PictureNeeds {
  space: () => { id: string; name: string };
  me: () => string;
  /** The viewer's own profile for this space, if they present one. */
  mine: () => Thing | null;
  /** How the viewer is shown in this space: their name, and where their avatar is served (null: none). */
  shownAs: () => { name: string; avatar: string | null };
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
  // One profile made here at most, however many fields and pictures are saved before it's read back.
  let making: Promise<{ ok: true; scope: string } | { ok: false; reason: string }> | null = null;
  const into = () => {
    const m = n.mine();
    if (m !== null) return Promise.resolve({ ok: true as const, scope: m.id });
    making ??= (async () => {
      const space = n.space().id;
      const made = await n.act(profile(n.me(), space, {}, space));
      if (!made.ok) return made;
      if (made.made === undefined) return { ok: false as const, reason: "The node made no profile." };
      const presented = await n.act(presentProfile(n.me(), made.made));
      return presented.ok ? { ok: true as const, scope: made.made } : presented;
    })().then((r) => {
      if (!r.ok) making = null;
      return r;
    });
    return making;
  };
  const save = async (f: SpaceProfileField, value: Json): Promise<Outcome> => {
    const p = await into();
    return p.ok ? n.act({ do: "set", scope: p.scope, prop: f, value }) : p;
  };
  const ownAvatar = () => {
    const m = n.mine();
    return m?.typed?.kind === "profile" && m.typed.avatar !== undefined;
  };
  return (
    <Modal label={`${o.title}: ${n.space().name}`} class="space-profile-dialog" onClose={n.close}>
      <form class="space-profile" onSubmit={(e) => { e.preventDefault(); }}>
        <h2>
          {o.title} <span class="space-profile-space">{n.space().name}</span>
        </h2>
        <p class="space-profile-note">Shown in place of your own here only. Leave a field empty to show your own.</p>
        <Show when={o.pictures.includes("avatar")}>
          <div class="identity-field space-profile-avatar" data-field="avatar">
            <span class="identity-label">Avatar</span>
            <PictureChooser label="Change avatar" prop="avatar" aspect={o.crop ? 1 : null} round own={ownAvatar()} into={into} n={n}>
              <Avatar id={n.me()} name={n.shownAs().name} size={80} src={n.shownAs().avatar} />
            </PictureChooser>
          </div>
        </Show>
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
