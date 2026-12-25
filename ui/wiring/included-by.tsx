import { module } from "../compose.tsx";
import { includedBy, includedByOptions } from "../modules/included-by.tsx";
import { whoIn } from "../parts/names.ts";
import { showPerson } from "../parts/person.ts";

export default module({
  decode: includedByOptions.decode,
  about: { label: "Passed on by", description: "Who reposted an item, above it, where it's listed for that.", places: "item", fields: includedByOptions.fields },
  make: (o, app, of) => includedBy(o, {
    // Putting something on one's own page without sharing it is passing it on; on a list, it's only kept.
    by: (row) => (row.shares === false && row.actor != null && row.actor === (row.place ?? app.shown?.thing) ? row.actor : null),
    who: whoIn(app),
    person: showPerson(app, of),
    icon: app.icon,
  }),
});
