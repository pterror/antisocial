/** How the viewer is known in one space, over how they're known elsewhere: a nickname, a picture, a line beside their name. */
import { For, Show, type JSX } from "solid-js";
import { Avatar } from "../../public/common.tsx";
import { Failed, saveField, useFailure, type Answered } from "../../public/failure.tsx";
import { opt, options } from "../../public/space/options.ts";
import { Modal } from "../../public/space/surface.tsx";
import { PictureChooser, type PictureProps } from "../picture.tsx";
import type { Flair } from "../parts/flair.ts";
import type { Shown } from "../people.ts";
import { FlairPill } from "./byline.tsx";

export const spaceProfileOptions = options({
  title: opt.text("Profile here"),
  /** Drawn as this button where it's placed, opening it, if set; else something else opens it (a space's menu). */
  button: opt.textOrNone(),
  /** Whether they can have another picture here too. */
  picture: opt.bool(true),
  crop: opt.bool(true),
  /** Whether they can be called something else here. */
  nickname: opt.bool(true),
  /** What the line beside their name is called, if they can have one. */
  flair: opt.textOrNone(),
  /** The backgrounds offered for it, as `#rrggbb`; none: it has no colors here. */
  colors: opt.texts([]),
  /** The text colors offered on a background: light, then dark. */
  light: opt.text("#ffffff"),
  dark: opt.text("#1a1a1a"),
});

export type SpaceProfileOptions = ReturnType<typeof spaceProfileOptions.decode>;

export interface SpaceProfileNeeds {
  space: () => string;
  /** The viewer as they're shown here. */
  me: () => Shown;
  /** What they're called here, empty where that's their own name, and whether they have a picture of their own here. */
  here: () => { name: string; pictured: boolean };
  rename: (name: string) => Promise<Answered>;
  picture: { save: PictureProps["save"]; remove: () => Promise<Answered> };
  flair: { now: () => Flair | null; set: (to: Partial<Flair>) => Promise<Answered> };
  /** Whether the viewer is in the space, so has a profile there. */
  member: () => boolean;
  isOpen: () => boolean;
  open: () => void;
  close: () => void;
  icon: (meaning: string, label?: string) => JSX.Element;
}

export function spaceProfile(o: SpaceProfileOptions, n: SpaceProfileNeeds) {
  return {
    draw: () => (
      <>
        <Show when={n.member() ? o.button : null}>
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
  return (
    <Modal label={`${o.title}: ${n.space()}`} class="space-profile-dialog" onClose={n.close}>
      <form class="space-profile" onSubmit={(e) => { e.preventDefault(); }}>
        <h2>
          {o.title} <span class="space-profile-space">{n.space()}</span>
        </h2>
        <p class="space-profile-note">Shown in place of your own here only. Leave a field empty to show your own.</p>
        <Show when={o.picture}>
          <div class="identity-field space-profile-avatar" data-field="avatar">
            <span class="identity-label">Avatar</span>
            <PictureChooser label="Change avatar" prop="avatar" aspect={o.crop ? 1 : null} round save={n.picture.save} remove={n.here().pictured ? n.picture.remove : null} icon={n.icon}>
              <Avatar id={n.me().id} name={n.me().name} size={80} src={n.me().picture} />
            </PictureChooser>
          </div>
        </Show>
        <Show when={o.nickname}>
          <label class="identity-field" data-field="name">
            <span class="identity-label">Nickname</span>
            <input value={n.here().name} maxLength={32} onChange={(e) => { const name = e.currentTarget.value.trim(); void saveField(saving.attempt, () => n.rename(name), e.currentTarget, () => n.here().name); }} />
          </label>
        </Show>
        <Show when={o.flair}>
          {(label) => (
            <label class="identity-field" data-field="flair">
              <span class="identity-label">{label()}</span>
              <input value={n.flair.now()?.text ?? ""} maxLength={32} onChange={(e) => { const text = e.currentTarget.value.trim(); void saveField(saving.attempt, () => n.flair.set({ text }), e.currentTarget, () => n.flair.now()?.text ?? ""); }} />
            </label>
          )}
        </Show>
        <Show when={o.flair !== null && o.colors.length > 0 ? n.flair.now() : null}>{(f) => <FlairColors o={o} flair={f()} set={(to) => void saving.attempt(n.flair.set(to))} />}</Show>
        <Failed reason={saving.failed()} />
        <button type="button" class="close" aria-label="Close" onClick={() => { n.close(); }}>
          {n.icon("close")}
        </button>
      </form>
    </Modal>
  );
}

function FlairColors(props: { o: SpaceProfileOptions; flair: Flair; set: (to: Partial<Flair>) => void }) {
  const { o } = props;
  return (
    <div class="space-profile-flair">
      <FlairPill flair={props.flair} preview />
      <span class="label-colours" role="radiogroup" aria-label="Flair background">
        <button type="button" role="radio" class="label-swatch" data-none="" aria-checked={props.flair.background === null} aria-label="No color" onClick={() => { props.set({ background: null, color: null }); }} />
        <For each={o.colors}>
          {(c) => <button type="button" role="radio" class="label-swatch" style={{ "--swatch": c }} aria-checked={props.flair.background === c} aria-label={c} onClick={() => { props.set({ background: c, color: props.flair.color ?? o.light }); }} />}
        </For>
      </span>
      <Show when={props.flair.background !== null}>
        <span class="label-ink" role="radiogroup" aria-label="Flair text">
          <button type="button" role="radio" aria-checked={props.flair.color === o.light} onClick={() => { props.set({ color: o.light }); }}>
            Light text
          </button>
          <button type="button" role="radio" aria-checked={props.flair.color === o.dark} onClick={() => { props.set({ color: o.dark }); }}>
            Dark text
          </button>
        </span>
      </Show>
    </div>
  );
}
