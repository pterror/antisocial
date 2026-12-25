/** Editing one's own profile over the page: its pictures, banner color, names, pronouns, bio, and how the page looks to everyone. */
import { Show, type JSX } from "solid-js";
import { Ready } from "../../public/common.tsx";
import type { Answered } from "../../public/failure.tsx";
import { opt, options } from "../../public/space/options.ts";
import type { Loaded } from "../../public/space/read.ts";
import { Modal } from "../../public/space/surface.tsx";
import { IdentityForm, PROFILE_PICTURES, ProfilePictures, type Field, type ProfilePicturesProps } from "../identity.tsx";
import type { Profile } from "../parts/profiles.ts";

export const profileEditorOptions = options({
  /** Which of the profile's pictures can be changed here. */
  pictures: opt.choices(PROFILE_PICTURES, [...PROFILE_PICTURES]),
  /** Which of those can be removed, back to the site's default. */
  removable: opt.choices(PROFILE_PICTURES, [...PROFILE_PICTURES]),
  /** Whether a chosen picture is cropped to its shape before it's sent. */
  crop: opt.bool(true),
});

export type ProfileEditorOptions = ReturnType<typeof profileEditorOptions.decode>;

export interface ProfileEditorNeeds {
  me: () => Loaded<Profile | null>;
  save: (field: Field, value: string) => Promise<Answered>;
  change: ProfilePicturesProps["change"];
  isOpen: () => boolean;
  close: () => void;
  /** Opens the look of the viewer's own page in the style editor beside it; null where that page isn't what's shown. */
  editLook: () => (() => void) | null;
  icon: (meaning: string, label?: string) => JSX.Element;
}

export function profileEditor(o: ProfileEditorOptions, n: ProfileEditorNeeds) {
  return { draw: () => <Show when={n.isOpen()}><Editor o={o} n={n} /></Show> };
}

const FIELDS: readonly Field[] = ["name", "about", "pronouns", "handle", "banner"];

function Editor(props: { o: ProfileEditorOptions; n: ProfileEditorNeeds }) {
  const { o, n } = props;
  return (
    <Modal label="Edit profile" class="profile-editor" onClose={n.close}>
      <header class="profile-editor-bar">
        <button type="button" class="close" aria-label="Close" onClick={() => { n.close(); }}>
          {n.icon("close")}
        </button>
        <h2>Edit profile</h2>
        <button type="button" class="primary" onClick={() => { n.close(); }}>
          Done
        </button>
      </header>
      <Ready load={n.me()}>
        {(me) => (
          <Show when={me}>
            {(p) => (
              <>
                <ProfilePictures me={p()} pictures={o.pictures} removable={o.removable} crop={o.crop} size={112} change={n.change} icon={n.icon} />
                <IdentityForm me={p()} save={n.save} fields={FIELDS} />
                <Show when={n.editLook()}>
                  {(editLook) => (
                    <section class="profile-editor-look">
                      <h3>Your page's look</h3>
                      <p class="settings-note">A stylesheet for your profile, seen by everyone who visits it.</p>
                      <button type="button" data-open="look" onClick={() => { const open = editLook(); n.close(); open(); }}>
                        Edit the look
                      </button>
                    </section>
                  )}
                </Show>
              </>
            )}
          </Show>
        )}
      </Ready>
    </Modal>
  );
}
