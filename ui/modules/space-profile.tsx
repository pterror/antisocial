/** How the viewer is known in one space, over how they're known elsewhere: a nickname, a picture. */
import { Show, type JSX } from "solid-js";
import { Avatar } from "../../public/common.tsx";
import { Failed, saveField, useFailure, type Answered } from "../../public/failure.tsx";
import { opt, options } from "../../public/space/options.ts";
import { Modal } from "../../public/space/surface.tsx";
import { PictureChooser, type PictureProps } from "../picture.tsx";
import type { Shown } from "../people.ts";

export const spaceProfileOptions = options({
  title: opt.text("Profile here"),
  /** Drawn as this button where it's placed, opening it, if set; else something else opens it (a space's menu). */
  button: opt.textOrNone(),
  /** Whether they can have another picture here too. */
  picture: opt.bool(true),
  crop: opt.bool(true),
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
        <label class="identity-field" data-field="name">
          <span class="identity-label">Nickname</span>
          <input value={n.here().name} maxLength={32} onChange={(e) => { const name = e.currentTarget.value.trim(); void saveField(saving.attempt, () => n.rename(name), e.currentTarget, () => n.here().name); }} />
        </label>
        <Failed reason={saving.failed()} />
        <button type="button" class="close" aria-label="Close" onClick={() => { n.close(); }}>
          {n.icon("close")}
        </button>
      </form>
    </Modal>
  );
}
