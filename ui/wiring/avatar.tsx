import { module } from "../compose.tsx";
import { avatar, avatarOptions } from "../modules/avatar.tsx";
import { whoIn } from "../parts/names.ts";
import { showPerson } from "../parts/person.ts";

export default module({
  decode: avatarOptions.decode,
  about: { label: "Author's picture", description: "The author's picture beside an item; opening it shows the person.", places: "item", fields: avatarOptions.fields },
  make: (o, app, of) => avatar(o, { person: showPerson(app, of), who: whoIn(app) }),
});
