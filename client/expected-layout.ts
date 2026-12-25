/** What laying a place out is expected to do. */
import { key, str, type Expect } from "./expected.ts";
import type { Json } from "./protocol.ts";
import type { Fields } from "./view.ts";

const isObj = (v: Json): v is Record<string, Json> => typeof v === "object" && v !== null && !Array.isArray(v);

/** The rows `layout` gives for parts one inside another. Their ids, below zero, aren't the server's, and only say what's in what. */
function rowsFor(parts: Json | undefined, layout: string, mine: boolean): Fields[] {
  const out: Fields[] = [];
  const lay = (list: Json | undefined, within: number | null) => {
    (Array.isArray(list) ? list : []).filter(isObj).forEach((p, i) => {
      const id = -out.length - 1;
      out.push({ id, module: p.module ?? "", within, rank: String(i + 1).padStart(9, "0"), options: p.options ?? {}, layout, mine, changed: false });
      lay(p.parts, id);
    });
  };
  lay(parts, null);
  return out;
}

export const EXPECTED_LAYOUT: Record<string, Expect> = {
  set_layout: (args) => {
    const [layout, mine] = [str(args.layout) ?? "", args.mine === true];
    return [{
      view: "layout",
      where: (v) => v.place === key(args.place),
      edit: (rows) => {
        for (const id of [...rows.keys()]) { const r = rows.get(id); if (r?.layout === layout && r.mine === mine) rows.delete(id); }
        for (const r of rowsFor(args.parts, layout, mine)) rows.set(JSON.stringify(r.id), r);
      },
    }];
  },
};
