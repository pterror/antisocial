import { createMemo, mapArray } from "solid-js";
import type { Key } from "../../client/index.ts";
import { DATABASE, PAGE } from "../blocks/pages.ts";
import { module, none } from "../compose.tsx";
import { called, facts, styleOf } from "../item.ts";
import { createView } from "../live.ts";
import { table, type TableRow } from "../modules/table.tsx";
import { leavesHere, shownAs } from "../parts/notebook.ts";

const text = (v: unknown): string => (typeof v === "string" || typeof v === "number" ? String(v) : "");

export default module({
  decode: none,
  about: { label: "Database table", description: "The database shown, a page in each row.", places: "layout", fields: {} },
  make: (o, app, of) => {
    const shown = () => shownAs(app, DATABASE);
    const all = leavesHere(app, of);
    const here = createMemo(() => { const d = shown(); return d === null ? undefined : all().get(d.thing); });
    // One that isn't in the notebook.
    const other = createView(app.client, () => { const d = shown(); return d === null || here() !== undefined ? null : { view: "holds", args: { place: d.thing } }; });
    const pages = createMemo(() => here()?.pages.filter((p) => p.kind === PAGE).map((p) => p.id) ?? other.ids().filter((id) => styleOf(other.row(id)?.item) === PAGE));
    const item = (id: Key) => all().get(id)?.item ?? other.row(id)?.item;
    const rows = createMemo(mapArray(pages, (id): TableRow => ({
      id,
      get name() { return called(item(id)); },
      cell: (column) => text(facts(item(id), "detail").find((d) => d.label === column)?.value),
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
