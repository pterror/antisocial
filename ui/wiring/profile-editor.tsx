import { module } from "../compose.tsx";
import { profileEditor, profileEditorOptions } from "../modules/profile-editor.tsx";
import { saveIdentity } from "../parts/identity.ts";
import { pictureFor } from "../parts/pictures.ts";
import { createProfile } from "../parts/profiles.ts";
import { opener, openFor } from "../parts/surfaces.ts";

const EDIT = "edit-profile";

export default module({
  decode: profileEditorOptions.decode,
  about: { label: "Profile editor", description: "Editing one's own profile, over the page.", places: "layout", fields: profileEditorOptions.fields },
  lends: { editProfile: (_o, app) => () => { opener(app, EDIT)(app.me); } },
  make: (o, app) => {
    const isOpen = () => openFor(app, EDIT) !== null;
    return profileEditor(o, {
      me: createProfile(app.client, () => (isOpen() ? app.me : null)),
      save: saveIdentity(app),
      change: (use) => pictureFor(app, () => app.me, use),
      isOpen,
      close: () => { app.open.set(null); },
      editLook: () => (app.space.thing === app.me && app.page === "profile" ? app.style : null),
      icon: app.icon,
    });
  },
});
