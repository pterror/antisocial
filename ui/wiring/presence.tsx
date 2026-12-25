import { module } from "../compose.tsx";
import { presence, presenceOptions } from "../modules/presence.tsx";
import { chosenStatus, DOING } from "../parts/around.ts";

/** Input from the viewer anywhere on the page. */
const activity = (listener: () => void): (() => void) => {
  const events = ["pointerdown", "keydown", "wheel"] as const;
  for (const e of events) document.addEventListener(e, listener, { passive: true });
  return () => { for (const e of events) document.removeEventListener(e, listener); };
};

export default module({
  decode: presenceOptions.decode,
  about: { label: "Presence", description: "Says the viewer is here while the page is open, with the status they chose; member lists, cards and the user panel beside it show each person's.", places: "layout", fields: presenceOptions.fields },
  lends: { statuses: (o) => o.choices },
  make: (o, app, of) => presence(o, { chosen: chosenStatus(app, of).get, say: (s) => { app.client.be(DOING[s]); }, activity }),
});
