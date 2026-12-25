import { JOURNAL, makePage, PAGE } from "../blocks/pages.ts";
import { module } from "../compose.tsx";
import { slashCommandsOptions, slashSuggest, turnings } from "../modules/slash-commands.tsx";
import { doAll, shownAs } from "../parts/notebook.ts";
import "../parts/suggest.ts";
import "./document.tsx";

const UNTITLED = "Untitled";

export default module({
  decode: slashCommandsOptions.decode,
  about: { label: "Block menu", description: "Typing \"/\" lists what a block can become, and pages to make; it's also what a block's menu can turn it into.", places: "layout", fields: slashCommandsOptions.fields },
  lends: {
    turnings,
    suggest: (o, app) => {
      const into = () => shownAs(app, PAGE, JOURNAL)?.thing ?? null;
      return [slashSuggest(o, {
        canMake: () => into() !== null,
        make: (kind) => {
          const { page, acts } = makePage(into() ?? app.space.thing, UNTITLED, { style: kind });
          void doAll(app, acts);
          return { title: UNTITLED, url: app.links.sub(page) };
        },
        go: app.go,
        icon: (meaning) => app.editor.icon?.(meaning) ?? globalThis.document.createElement("span"),
      })];
    },
  },
  make: () => ({}),
});
