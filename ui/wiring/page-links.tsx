import { JOURNAL, LINK, PAGE } from "../blocks/pages.ts";
import { module } from "../compose.tsx";
import { pageLinksOptions, pageLinkSuggest } from "../modules/page-links.tsx";
import { pagesLike, shownAs } from "../parts/notebook.ts";
import "../parts/suggest.ts";

export default module({
  decode: pageLinksOptions.decode,
  about: { label: "Page links", description: "Typing \"[[\" offers pages to link to.", places: "layout", fields: pageLinksOptions.fields },
  lends: {
    suggest: (o, app, of) => {
      const from = () => shownAs(app, PAGE, JOURNAL)?.thing ?? null;
      const like = pagesLike(app, of);
      return [pageLinkSuggest(o, {
        pages: (text) => like(text).filter((p) => p.id !== from()),
        link: (to) => { const page = from(); if (page !== null) void app.act("refer_to", { thing: page, target: to, how: LINK }); },
        linkTo: (id) => app.links.sub(id),
        icon: (meaning) => app.editor.icon?.(meaning) ?? globalThis.document.createElement("span"),
      })];
    },
  },
  make: () => ({}),
});
