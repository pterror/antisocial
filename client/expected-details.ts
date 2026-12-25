/** What saying something of oneself in one place is expected to do. */
import { key, str, type Expect } from "./expected.ts";
import type { Fields } from "./view.ts";

export const EXPECTED_DETAILS: Record<string, Expect> = {
  set_detail_here: (args, a) => {
    const who = str(args.person) ?? a.me;
    const [label, value] = [key(args.label), str(args.value)];
    return [{
      view: "person",
      where: (v) => v.person === who && v.place === args.place,
      edit: (rows) => {
        for (const id of [...rows.keys()]) {
          const r = rows.get(id);
          if (r === undefined) continue;
          const rest = (Array.isArray(r.details) ? (r.details as unknown as Fields[]) : []).filter((d) => d.label !== label);
          rows.set(id, { ...r, details: value === null ? rest : [...rest, { label, value }] });
        }
      },
    }];
  },
};
