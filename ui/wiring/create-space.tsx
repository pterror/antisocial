import { module } from "../compose.tsx";
import { createSpace, createSpaceOptions } from "../modules/create-space.tsx";

export default module({
  decode: createSpaceOptions.decode,
  about: { label: "New space", description: "Making a space of the viewer's own: a server, a community.", places: "layout", fields: createSpaceOptions.fields },
  make: (o, app) => createSpace(o, {
    make: (name, about) => app.act("create_community", { name, about: about === "" ? null : about, channels: [...o.channels] }),
    myName: () => app.people.who(app.me).name,
    goTo: (id) => { app.go(app.links.space(id)); },
    icon: app.icon,
  }),
});
