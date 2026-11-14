/** Editing one's own profile over the page: its pictures, banner colour, names, pronouns, bio. */
import { Show, type JSX } from "solid-js";
import type { Action, Outcome } from "../../../src/actions.ts";
import { Ready } from "../../common.tsx";
import { IdentityForm, identityOf, Presenters, ProfilePictures, type PresentersNeeds, type ProfilePicturesNeeds } from "../identity.tsx";
import { PROFILE_PICTURES } from "../../../src/kinds.ts";
import { opt, options, type Obj } from "../options.ts";
import { createRead } from "../read.ts";
import { Modal } from "../surface.tsx";

export const profileEditorOptions = options({
  /** Which of the profile's pictures can be changed here: Quipline's banner and avatar, Photoloop's photo. */
  pictures: opt.choices(PROFILE_PICTURES, [...PROFILE_PICTURES]),
  /** Whether a chosen picture is cropped to its shape before it's sent. */
  /** Which of those can be removed, back to the site's default. */
  removable: opt.choices(PROFILE_PICTURES, [...PROFILE_PICTURES]),
  crop: opt.bool(true),
});

export type ProfileEditorOptions = ReturnType<typeof profileEditorOptions.decode>;
export const decodeProfileEditor = (o: Obj): ProfileEditorOptions => profileEditorOptions.decode(o);

export interface ProfileEditorNeeds extends PresentersNeeds, ProfilePicturesNeeds {
  act: (action: Action) => Promise<Outcome>;
  me: () => string;
  isOpen: () => boolean;
  close: () => void;
  /** Opens the look of the viewer's own page in the style editor beside it; null where it can't be styled. */
  editLook: () => (() => void) | null;
  icon: (meaning: string, label?: string) => JSX.Element;
}

export function profileEditor(o: ProfileEditorOptions, n: ProfileEditorNeeds) {
  return {
    draw: () => (
      <Show when={n.isOpen()}>
        <Editor o={o} n={n} />
      </Show>
    ),
  };
}

function Editor(props: { o: ProfileEditorOptions; n: ProfileEditorNeeds }) {
  const { o, n } = props;
  const t = createRead(n.changes, n.thing, () => [n.me(), 0]);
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
      <Ready load={t()}>
        {(being) => (
          <Show when={identityOf(being)}>
            {(p) => (
              <>
                <ProfilePictures me={p()} pictures={o.pictures} removable={o.removable} crop={o.crop} size={112} n={n} />
                <IdentityForm me={p()} act={n.act} fields={["name", "bio", "pronouns", "handle", "banner"]} />
                <Presenters me={p()} n={n} />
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
