import { module } from "../compose.tsx";
import { loadedOf } from "../live.ts";
import { tree, treeOptions } from "../modules/tree.tsx";
import { addPage, notebook } from "../parts/notebook.ts";

export default module({
  decode: treeOptions.decode,
  about: { label: "Page tree", description: "The notebook's pages and those in them; choosing one shows it.", places: "layout", fields: treeOptions.fields },
  make: (o, app, of) => {
    const top = notebook(app, of);
    return tree(o, {
      pages: () => loadedOf(top.live, top.leaves),
      shown: () => app.shown?.thing ?? null,
      linkTo: (id) => app.links.sub(id),
      home: () => app.links.space(app.space.thing),
      add: () => addPage(app, app.space.thing, "Untitled"),
    });
  },
});
