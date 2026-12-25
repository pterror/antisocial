import { NOBODY, WORLD, type Key } from "../../client/index.ts";
import { module } from "../compose.tsx";
import { createView } from "../live.ts";
import { notifyFrom, notifyFromOptions } from "../modules/notify-from.tsx";

export default module({
  decode: notifyFromOptions.decode,
  about: { label: "Whom notifications come from", description: "For each kind of notice, whether the viewer hears it from everyone, those they follow, or nobody.", places: "layout", fields: notifyFromOptions.fields },
  make: (o, app) => {
    const hears = createView<{ place: Key; why: string; yes: boolean; followed: boolean }>(app.client, () => (app.me === NOBODY ? null : { view: "mine", args: { of: "hears" } }));
    return notifyFrom(o, {
      from: (why) => {
        if (!hears.ready()) return undefined;
        const row = hears.rows().find((r) => r.place === WORLD && r.why === why);
        return row === undefined ? "everyone" : row.followed ? "followed" : row.yes ? "everyone" : "none";
      },
      choose: (why, from) => app.act("hear", { place: WORLD, why, yes: from !== "none", followed: from === "followed" }),
    });
  },
});
