/**
 * Linking to a page while writing, as notes apps do after `[[`: pages whose title starts with or
 * holds what's typed are suggested, and choosing one writes a markdown link to it and relates the
 * page written in to it by `links`, so backlinks and the graph see it. Its suggestions are handed to
 * writers by the wiring.
 */
import type { EditorView } from "@codemirror/view";
import type { Action, Outcome } from "../../../src/actions.ts";
import type { Suggest } from "../../text/editor.tsx";
import { opt, options, type Obj } from "../options.ts";

export const pageLinksOptions = options({
  /** The relation a link makes from the page written in. */
  rel: opt.text("links"),
  /** How many pages are suggested at most. */
  most: opt.int(8),
});

export type PageLinksOptions = ReturnType<typeof pageLinksOptions.decode>;
export const decodePageLinks = (o: Obj): PageLinksOptions => pageLinksOptions.decode(o);

/** Placed in a composition, it brings no part of its own: its suggestions are wired to writers. */
export function pageLinks() {
  return {};
}

export interface PageLinksNeeds {
  /** Pages the viewer may read whose title holds `text`, best first. */
  pages: (text: string) => Promise<readonly { id: string; title: string }[]>;
  act: (action: Action) => Promise<Outcome>;
  /** The page written in, if a page is. */
  from: () => string | null;
  linkTo: (id: string) => string;
  icon: (meaning: string) => Element;
}

/** `[[` and what's typed after it on the line, up to the cursor. */
const TYPED = /\[\[([^\]\n]*)$/;

/** Suggestions after `[[`: pages, each written as a link to it. */
export function pageLinkSuggest(o: PageLinksOptions, n: PageLinksNeeds): Suggest {
  return async (read, pos) => {
    const m = TYPED.exec(read(Math.max(0, pos - 80), pos));
    if (m === null) return undefined;
    const typed = m[1] ?? "";
    const from = n.from();
    const found = (await n.pages(typed)).filter((p) => p.id !== from).slice(0, o.most);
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
          if (from !== null) void n.act({ do: "relate", scope: from, rel: o.rel, to: p.id });
        },
      })),
    };
  };
}
