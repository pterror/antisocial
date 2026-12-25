import { PAGE } from "../blocks/pages.ts";
import { module, none } from "../compose.tsx";
import { pageActions } from "../modules/page-actions.tsx";
import { addPage, copyPage, shownAs } from "../parts/notebook.ts";

export default module({
  decode: none,
  about: { label: "Page actions", description: "A menu for the page shown: a page inside it, a copy of it.", places: "layout", fields: {} },
  make: (o, app, of) => pageActions(o, {
    page: () => shownAs(app, PAGE)?.thing ?? null,
    addInside: (page) => addPage(app, page, "Untitled"),
    duplicate: async (page) => {
      const done = await copyPage(app, of)(page);
      if (done.page !== undefined) app.go(app.links.sub(done.page));
      return done;
    },
    icon: app.icon,
  }),
});
