import { createMemo } from "solid-js";
import { NOBODY } from "../../client/index.ts";
import { module } from "../compose.tsx";
import { account, accountOptions } from "../modules/account.tsx";
import { handleOf } from "../parts/handles.ts";
import { pictureOf } from "../people.ts";

export default module({
  decode: accountOptions.decode,
  about: { label: "Account", description: "The viewer, and switching to another of their account's people.", places: "layout", fields: accountOptions.fields },
  make: (o, app, of) => account(o, {
    me: () => (app.me === NOBODY ? null : app.people.who(app.me)),
    handle: () => handleOf(app, of)(app.me),
    others: createMemo(() => app.here.people().filter((p) => p.id !== app.me).map((p) => ({ id: p.id, name: p.name, picture: pictureOf(p.picture) }))),
    switchTo: (id) => { app.here.switchTo(id); },
    icon: app.icon,
  }),
});
