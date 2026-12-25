/**
 * Linking to a page while writing, as notes apps do after `[[`: pages whose title starts with or
 * holds what's typed are suggested, and choosing one writes a markdown link to it and says that the
 * page written in links there. It brings no part of its own; its suggestions are lent to writers.
 */
import type { EditorView } from "@codemirror/view";
import type { Suggest } from "../../public/text/editor.tsx";
import { opt, options } from "../../public/space/options.ts";

export const pageLinksOptions = options({
  /** How many pages are suggested at most. */
  most: opt.int(8),
});

export type PageLinksOptions = ReturnType<typeof pageLinksOptions.decode>;

export interface PageLinksNeeds {
  /** Pages whose title holds `text`, best first, without the one written in. */
  pages: (text: string) => readonly { id: string; title: string }[];
  /** Says that the page written in links to this one. */
  link: (to: string) => void;
  linkTo: (id: string) => string;
  icon: (meaning: string) => Element;
}

/** `[[` and what's typed after it on the line, up to the cursor. */
const TYPED = /\[\[([^\]\n]*)$/;

export function pageLinkSuggest(o: PageLinksOptions, n: PageLinksNeeds): Suggest {
  return (read, pos) => {
    const m = TYPED.exec(read(Math.max(0, pos - 80), pos));
    if (m === null) return undefined;
    const typed = m[1] ?? "";
    const found = n.pages(typed).slice(0, o.most);
    if (found.length === 0) return undefined;
    return {
      from: pos - typed.length,
      to: pos,
      options: found.map((p) => ({
        label: p.title,
        section: "Link to page",
        icon: () => n.icon("file"),
        apply: (view: EditorView, at: number, to: number) => {
          const link = `[${p.title}](${n.linkTo(p.id)})`;
          view.dispatch({ changes: { from: at - 2, to: view.state.sliceDoc(to, to + 2) === "]]" ? to + 2 : to, insert: link }, selection: { anchor: at - 2 + link.length }, userEvent: "input.complete" });
          n.link(p.id);
        },
      })),
    };
  };
}
