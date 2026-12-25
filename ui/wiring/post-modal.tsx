import { createSignal } from "solid-js";
import type { Key } from "../../client/index.ts";
import { module, none, shared } from "../compose.tsx";
import { createThing, loadedOf } from "../live.ts";
import { postModal } from "../modules/post-modal.tsx";
import { POST } from "../parts/discussion.ts";
import { photosFollowed, photosShown } from "../parts/photos.ts";
import { opener, openFor } from "../parts/surfaces.ts";

declare module "../compose.tsx" {
  interface Loans {
    /** Opens an item on its own over the page, one of those given. */
    openAmong: (item: Key, among: () => readonly Key[]) => void;
  }
}

/** What the open one was opened among. */
const amongOf = shared(() => {
  const [get, set] = createSignal<() => readonly Key[]>(() => []);
  return { get, set: (among: () => readonly Key[]) => { set(() => among); } };
});

export default module({
  decode: none,
  about: { label: "Post over the page", description: "One post opened over the page, with the previous and next.", places: "layout", fields: {} },
  lends: {
    openItem: (_o, app, of) => (item) => { amongOf(app, of).set(() => []); opener(app, POST)(item); },
    openAmong: (_o, app, of) => (item, among) => { amongOf(app, of).set(among); opener(app, POST)(item); },
  },
  make: (o, app, of) => {
    const open = () => openFor(app, POST)?.id ?? null;
    /** As the page under it has it, so it's there at once. */
    const held = () => { const id = open(); return id === null ? undefined : (app.shown === null ? photosFollowed : photosShown)(app, of).row(id); };
    const asked = createThing(app.client, () => (held() === undefined ? open() : null));
    return postModal(o, {
      open,
      among: () => amongOf(app, of).get()(),
      item: () => { const row = held(); return row === undefined ? loadedOf(asked.live, asked.thing) : { state: "ready", value: row }; },
      go: (id) => { opener(app, POST)(id); },
      close: () => { app.open.set(null); },
      drawItem: app.drawItem,
      icon: app.icon,
    });
  },
});
