import type { Args, Fields } from "../../client/index.ts";
import { module, type App } from "../compose.tsx";
import type { ExportSource, Made } from "../export.ts";
import { ExportPanel, exportDataOptions } from "../modules/export-data.tsx";
import "../parts/sections.ts";
import { pictureOf } from "../people.ts";

/** How many things are asked for at a time. */
const AT_ONCE = 200;

function sourceOf(app: App): ExportSource {
  const ask = async (view: string, args: Args): Promise<readonly Fields[]> => {
    const a = await app.client.once(view, args);
    if (!a.ok) throw new Error(a.why);
    return a.rows;
  };
  return {
    me: () => ({ id: app.me, name: app.people.who(app.me).name }),
    made: async (after) => (await ask("made", { count: AT_ONCE, ...(after === null ? {} : { after }) })) as unknown as readonly Made[],
    mine: (of) => ask("mine", { of }),
    file: async (thing) => {
      const at = pictureOf(thing);
      const got = at === null ? null : await fetch(at);
      if (got === null || got.status === 404) return null;
      if (!got.ok) throw new Error(`A file couldn't be read (${String(got.status)}). Try again.`);
      return new Uint8Array(await got.arrayBuffer());
    },
  };
}

export default module({
  decode: exportDataOptions.decode,
  about: { label: "Export data", description: "An archive of what the viewer made, from their settings.", places: "layout", fields: exportDataOptions.fields },
  lends: { userSection: (o, app) => () => ({ label: o.label, draw: () => <ExportPanel o={o} n={{ source: sourceOf(app), icon: app.icon }} /> }) },
  make: () => ({}),
});
