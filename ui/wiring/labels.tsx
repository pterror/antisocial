import { module, type App, type Of } from "../compose.tsx";
import { LabelList, labels, labelsOptions, type LabelsOptions } from "../modules/labels.tsx";
import { createLabels, labelsShown } from "../parts/labels.tsx";
import { createMay } from "../parts/may.ts";
import "../parts/sections.ts";

const listOf = (o: LabelsOptions, app: App, of: Of) => (o.in === "shown" ? labelsShown(app, of) : createLabels(app.client, () => app.space.thing));

export default module({
  decode: labelsOptions.decode,
  about: { label: "Labels", description: "Labels from a place's list on its items (flair, a forum's tags with emoji): pills, and the author's choice; the list itself is edited in the space's settings.", places: "item", fields: labelsOptions.fields },
  lends: {
    spaceSection: (o, app, of) => {
      const place = () => (o.in === "shown" ? (app.shown?.thing ?? null) : app.space.thing);
      const may = o.editable ? createMay(app, place, ["edit"]) : () => false;
      const { rows } = listOf(o, app, of);
      const n = {
        offered: rows,
        add: (name: string, look: { emoji: string | null; background: string | null; color: string | null }) => app.act("add_label", { place: place(), name, ...look }),
        change: (l: { label: string; name: string | null }, look: { emoji: string | null; background: string | null; color: string | null }) => app.act("change_label", { label: l.label, name: l.name ?? "", ...look }),
        remove: (l: { label: string }) => app.act("remove", { thing: l.label }),
      };
      return () => (o.editable && may("edit") ? { label: o.title, draw: () => <LabelList o={o} n={n} /> } : null);
    },
  },
  make: (o, app, of) => labels(o, { me: app.me, offered: listOf(o, app, of).rows, put: (thing, all) => app.act("label_it", { thing, labels: [...all] }), icon: app.icon }),
});
