import type { Json } from "../../client/index.ts";
import { module } from "../compose.tsx";
import { createView } from "../live.ts";
import { edit, editOptions } from "../modules/edit.tsx";
import { whoIn } from "../parts/names.ts";

/** As `versions` has it: a row of a kind as it was before a change. */
interface Was {
  at: string;
  what: string;
  was: Readonly<Record<string, Json>> | null;
}

export default module({
  decode: editOptions.decode,
  about: { label: "Editing", description: "Changing the words of an item one wrote, the mark that it was changed, and what it said before.", places: "item", fields: editOptions.fields },
  make: (o, app) => edit(o, {
    change: (thing, text) => app.act("change", { thing, text }),
    me: app.me,
    nameOf: (id) => whoIn(app)(id).name,
    versions: (thing) => {
      const view = createView<Was>(app.client, () => ({ view: "versions", args: { thing } }));
      return () => view.rows().filter((v) => v.what === "said").map((v) => ({ until: Date.parse(v.at), body: typeof v.was?.body === "string" ? v.was.body : "" }));
    },
    editing: app.editing,
    editor: app.editor,
    icon: app.icon,
  }),
});
