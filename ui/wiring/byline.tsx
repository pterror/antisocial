import { module } from "../compose.tsx";
import { byline, bylineOptions } from "../modules/byline.tsx";
import { knownHere } from "../parts/flair.ts";
import { handleOf } from "../parts/handles.ts";
import { whoIn } from "../parts/names.ts";
import { showPerson } from "../parts/person.ts";
import { colorOf } from "../parts/roles.ts";

export default module({
  decode: bylineOptions.decode,
  about: { label: "Byline", description: "Who wrote an item and when; opening the name shows the person.", places: "item", fields: bylineOptions.fields },
  make: (o, app, of) => byline(o, {
    linkTo: (id) => app.links.focus(id),
    person: showPerson(app, of),
    who: whoIn(app),
    // Who has their flair drawn is asked about for that, which says their handle too.
    handle: o.flair ? (id) => knownHere(app, of)(id).handle : handleOf(app, of),
    color: colorOf(app, of),
    flair: (id) => knownHere(app, of)(id).flair,
  }),
});
