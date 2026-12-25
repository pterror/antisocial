import { LINK } from "../blocks/pages.ts";
import { module, none } from "../compose.tsx";
import { refers } from "../item.ts";
import { loadedOf } from "../live.ts";
import { graph } from "../modules/graph.tsx";
import { notebook, pagesHere } from "../parts/notebook.ts";

export default module({
  decode: none,
  about: { label: "Link graph", description: "The notebook's pages and the links between them, while no page is shown.", places: "layout", fields: {} },
  make: (o, app, of) => {
    const top = notebook(app, of);
    const pages = pagesHere(app, of);
    return graph(o, {
      pages: () => (app.shown === null ? loadedOf({ ...top.live, ready: top.whole }, () => pages().map((p) => ({ id: p.id, get name() { return p.name; }, get links() { return refers(p.item, LINK); } }))) : null),
      linkTo: (id) => app.links.sub(id),
    });
  },
});
