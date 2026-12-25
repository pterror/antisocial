import { module } from "../compose.tsx";
import { byline, bylineOptions } from "../modules/byline.tsx";
import { handleOf } from "../parts/handles.ts";
import { whoIn } from "../parts/names.ts";
import { showPerson } from "../parts/person.ts";
import { colorOf } from "../parts/roles.ts";

export default module({
  decode: bylineOptions.decode,
  about: { label: "Byline", description: "Who wrote an item and when; opening the name shows the person.", places: "item", fields: bylineOptions.fields },
  make: (o, app, of) => byline(o, { linkTo: (id) => app.links.focus(id), person: showPerson(app, of), who: whoIn(app), handle: handleOf(app, of), color: colorOf(app, of) }),
});
