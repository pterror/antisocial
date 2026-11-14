/**
 * Full-text search in a notes vault: every word must match, results grouped by page with the lines
 * that matched, each leading to its page.
 */
import { useState } from "preact/hooks";
import { titleOf, type Thing } from "../../things.ts";
import { get, type Obj } from "../options.ts";
import { usePages } from "../pages.ts";

export interface NoteSearchOptions {
  label: string;
  n: number;
}

export const decodeNoteSearch = (o: Obj): NoteSearchOptions => ({ label: get.str(o, "label", "Search notes"), n: get.int(o, "n", 50) });

export interface NoteQuery {
  text: string;
  filters: { in?: string[]; kinds?: string[] };
  sort: "relevance";
  n: number;
  cursor?: string;
}

export interface NoteHit {
  id: string;
  kind: string;
  within: readonly { id: string; kind: string }[];
  snippet: string;
  thing: Thing;
}

export interface NoteSearchNeeds {
  search: (q: NoteQuery) => Promise<{ hits: readonly NoteHit[]; next: string | null }>;
  /** The vault searched. */
  space: () => Thing;
  /** A page's name, as the viewer sees it. */
  nameOf: (page: string) => string;
  linkTo: (page: string) => string;
}

const PAGES = new Set(["page", "journal", "database"]);

export function noteSearch(o: NoteSearchOptions, n: NoteSearchNeeds) {
  return { draw: () => <NoteSearch o={o} n={n} /> };
}

function NoteSearch(props: { o: NoteSearchOptions; n: NoteSearchNeeds }) {
  const { o, n } = props;
  const [text, setText] = useState("");
  const q: NoteQuery | null = text.trim() === "" ? null : { text, sort: "relevance", n: o.n, filters: { in: [n.space().id], kinds: ["page", "journal", "database", "block"] } };
  const pages = usePages(n.search, q);
  const groups = new Map<string, { title: string; lines: string[] }>();
  if (pages.state === "ready") {
    for (const h of pages.hits) {
      const page = PAGES.has(h.kind) ? h.id : h.within.find((w) => PAGES.has(w.kind))?.id;
      if (page === undefined) continue;
      const g = groups.get(page) ?? { title: page === h.id ? titleOf(h.thing) : n.nameOf(page), lines: [] };
      if (page !== h.id) g.lines.push(h.snippet);
      groups.set(page, g);
    }
  }
  return (
    <section class="note-search" aria-label={o.label}>
      <input type="search" class="note-search-input" aria-label={o.label} placeholder={o.label} value={text} onInput={(e) => { setText(e.currentTarget.value); }} />
      {pages.state === "ready" && (
        <p class="note-search-count" role="status">
          {groups.size === 0 ? "No matches" : `${String(groups.size)} ${groups.size === 1 ? "page" : "pages"}`}
        </p>
      )}
      <ul class="note-search-results">
        {[...groups].map(([id, g]) => (
          <li key={id} class="note-search-page">
            <a class="note-search-title" href={n.linkTo(id)}>
              {g.title}
            </a>
            {g.lines.length > 0 && (
              <ul class="note-search-lines">
                {g.lines.map((l, i) => (
                  <li key={i} class="note-search-line">
                    {l}
                  </li>
                ))}
              </ul>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
