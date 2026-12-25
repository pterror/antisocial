import { addBlocks } from "../blocks/blocks.ts";
import { DAY, JOURNAL, PAGE, wordsOf } from "../blocks/pages.ts";
import { answered, module } from "../compose.tsx";
import { called, facts } from "../item.ts";
import { document, documentCommands, documentOptions } from "../modules/document.tsx";
import { mayWrite, meantFor, openWords, pagesLike, shownAs } from "../parts/notebook.ts";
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
        // Where nothing was ever written, whether they may begin has to be known.
        return p === null || (writable() === null && wordsOf(p.item) === null) ? null : { id: p.thing, name: called(p.item), daily: facts(p.item, "detail").some((d) => d.label === DAY), writable: writable() !== false };
      },
      open: (page) => open(page, writable()),
      rename: (page, name) => answered(app.client.act("rename", { thing: page, name }, { note: meantFor(page, called(shownAs(app, PAGE, JOURNAL)?.item)) })),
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
