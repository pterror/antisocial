import { addBlocks } from "../blocks/blocks.ts";
import { DAY, JOURNAL, PAGE } from "../blocks/pages.ts";
import { module } from "../compose.tsx";
import { called, facts } from "../item.ts";
import { document, documentCommands, documentOptions } from "../modules/document.tsx";
import { mayWrite, openWords, pagesLike, shownAs } from "../parts/notebook.ts";
import { suggestIn } from "../parts/suggest.ts";
import type { Turning } from "../../public/space/block-handle.tsx";

declare module "../compose.tsx" {
  interface Loans {
    /** What a block can be turned into. */
    turnings: readonly Turning[];
  }
}

export default module({
  decode: documentOptions.decode,
  about: { label: "Document", description: "The page shown, written as one document of blocks, by everyone who may at once.", places: "layout", fields: documentOptions.fields },
  commands: documentCommands,
  make: (o, app, of) => {
    const writable = mayWrite(app, of);
    const open = openWords(app, of);
    return document(o, {
      page: () => {
        const p = shownAs(app, PAGE, JOURNAL);
        return p === null ? null : { id: p.thing, name: called(p.item), daily: facts(p.item, "detail").some((d) => d.label === DAY), writable: writable() };
      },
      open: (page) => open(page, writable()),
      rename: (page, name) => app.act("rename", { thing: page, name }),
      editor: app.editor,
      suggest: suggestIn(app, of),
      turnings: () => of.lent("turnings", app).flat(),
      pages: pagesLike(app, of),
      append: async (page, block) => {
        const t = open(page, true);
        const refused = new Promise<void>((yes) => { t.onRefusal(() => { yes(); }); });
        await Promise.race([t.ready, refused]);
        if (t.refusal === null) addBlocks(t.doc, [block]);
        const why = t.refusal;
        t.close();
        return why === null ? { ok: true } : { ok: false, reason: why.why };
      },
      go: app.go,
      icon: app.icon,
    });
  },
});
