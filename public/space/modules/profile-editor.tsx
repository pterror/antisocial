/** Editing one's own profile over the page: banner colour, names, pronouns, bio. */
import type { JSX } from "preact";
import type { Action, Outcome } from "../../../src/actions.ts";
import type { Thing } from "../../things.ts";
import { Avatar, Show } from "../../common.tsx";
import { bannerColour, IdentityForm, identityOf } from "../identity.tsx";
import { useRead } from "../read.ts";
import { Modal } from "../surface.tsx";

export interface ProfileEditorNeeds {
  /** Tells when answers already given may be out of date. */
  changes: (listener: () => void) => () => void;
  thing: (id: string, depth: number) => Promise<Thing>;
  act: (action: Action) => Promise<Outcome>;
  me: () => string;
  isOpen: () => boolean;
  close: () => void;
  /** Opens the look of the viewer's own page in the style editor beside it; null where it can't be styled. */
  editLook: (() => void) | null;
  icon: (meaning: string, label?: string) => JSX.Element;
}

export function profileEditor(_o: unknown, n: ProfileEditorNeeds) {
  return { draw: () => (n.isOpen() ? <Editor n={n} /> : null) };
}

function Editor(props: { n: ProfileEditorNeeds }) {
  const { n } = props;
  const t = useRead(n.changes, n.thing, [n.me(), 0]);
  return (
    <Modal label="Edit profile" class="profile-editor" onClose={n.close}>
      <header class="profile-editor-bar">
        <button type="button" class="close" aria-label="Close" onClick={n.close}>
          {n.icon("close")}
        </button>
        <h2>Edit profile</h2>
        <button type="button" class="primary" onClick={n.close}>
          Done
        </button>
      </header>
      <Show load={t}>
        {(being) => {
          const p = identityOf(being);
          if (p === null) return null;
          return (
            <>
              <div class="profile-banner" style={{ "--banner": bannerColour(p) }} />
              <div class="profile-head">
                <Avatar id={p.id} name={p.name} size={112} />
              </div>
              <IdentityForm me={p} act={n.act} fields={["name", "bio", "pronouns", "handle", "banner"]} />
              {n.editLook !== null && (
                <section class="profile-editor-look">
                  <h3>Your page's look</h3>
                  <p class="settings-note">A stylesheet for your profile, seen by everyone who visits it.</p>
                  <button type="button" data-open="look" onClick={() => { n.close(); n.editLook?.(); }}>
                    Edit the look
                  </button>
                </section>
              )}
            </>
          );
        }}
      </Show>
    </Modal>
  );
}
