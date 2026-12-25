import { createSignal, onCleanup } from "solid-js";
import type { Key } from "../../client/index.ts";
import { module } from "../compose.tsx";
import { createView } from "../live.ts";
import { notifySettings, notifySettingsOptions } from "../modules/notify-settings.tsx";
import { hearing } from "../parts/hearing.ts";
import { nameInSpace, nameOf } from "../parts/names.ts";

/** How often a mute that ends is looked at again, in ms. */
const LOOK_MS = 30_000;

export default module({
  decode: notifySettingsOptions.decode,
  about: { label: "Notification settings", description: "What the viewer hears about in the space and in what it shows, and muting them for a while.", places: "either", fields: notifySettingsOptions.fields },
  make: (o, app, of) => {
    const { level, hear } = hearing(app, of);
    const mutes = createView<{ who: Key; until: string | null }>(app.client, () => ({ view: "mine", args: { of: "mute" } }));
    const [now, setNow] = createSignal(Date.now());
    const looking = setInterval(() => { setNow(Date.now()); }, LOOK_MS);
    onCleanup(() => { clearInterval(looking); });
    return notifySettings(o, {
      level,
      hear,
      muted: (place) => {
        const m = mutes.rows().find((r) => r.who === place);
        if (m === undefined) return undefined;
        const until = m.until === null ? null : Date.parse(m.until);
        return until !== null && until <= now() ? undefined : until;
      },
      mute: (who, minutes) => app.act("mute", minutes === undefined ? { who, yes: false } : { who, until: minutes === null ? null : new Date(Date.now() + minutes * 60_000).toISOString() }),
      // Everything that's said to somebody is about them, so what they hear of themselves is no level of their conversations.
      space: () => (app.space.thing === app.me ? null : { id: app.space.thing, name: nameOf(app)(app.space) }),
      shown: () => (app.shown === null || app.shown.thing === app.space.thing ? null : { id: app.shown.thing, name: nameInSpace(app)(app.shown, app.space.thing === app.me ? "" : nameOf(app)(app.space)) }),
      icon: app.icon,
    });
  },
});
