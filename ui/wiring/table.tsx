import { createMemo, mapArray } from "solid-js";
import { DATABASE, PAGE } from "../blocks/pages.ts";
import { module, none } from "../compose.tsx";
import { called, facts, styleOf } from "../item.ts";
import { createView } from "../live.ts";
import { table, type TableRow } from "../modules/table.tsx";
import { shownAs } from "../parts/notebook.ts";

const text = (v: unknown): string => (typeof v === "string" || typeof v === "number" ? String(v) : "");

export default module({
  decode: none,
  about: { label: "Database table", description: "The database shown, a page in each row.", places: "layout", fields: {} },
  make: (o, app) => {
    const shown = () => shownAs(app, DATABASE);
    const inside = createView(app.client, () => { const d = shown(); return d === null ? null : { view: "holds", args: { place: d.thing } }; });
    const rows = createMemo(mapArray(() => inside.ids().filter((id) => styleOf(inside.row(id)?.item) === PAGE), (id): TableRow => ({
      id,
      get name() { return called(inside.row(id)?.item); },
      cell: (column) => text(facts(inside.row(id)?.item, "detail").find((d) => d.label === column)?.value),
    })));
    return table(o, {
      database: () => {
        const d = shown();
        return d === null ? null : { name: called(d.item), columns: facts(d.item, "field").toSorted((a, b) => (text(a.rank) < text(b.rank) ? -1 : 1)).map((f) => text(f.name)) };
      },
      rows,
      linkTo: (id) => app.links.sub(id),
    });
  },
});
