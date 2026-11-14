/**
 * The results of a chat's message search, in a panel beside the conversation: newest, oldest or
 * most relevant first, each with where it was said and a link that jumps to it.
 */
import { useState } from "preact/hooks";
import type { Thing } from "../../things.ts";
import { Avatar, owner, Time } from "../../common.tsx";
import { get, type Obj } from "../options.ts";
import { usePages } from "../pages.ts";

export interface SearchPanelOptions {
  n: number;
}

export const decodeSearchPanel = (o: Obj): SearchPanelOptions => ({ n: get.int(o, "n", 25) });

type Sort = "newest" | "oldest" | "relevance";

export interface PanelQuery {
  text: string;
  filters: { from?: string[]; in?: string[]; has?: ("link" | "image" | "embed")[]; mentions?: string[]; kinds?: string[]; before?: number; after?: number };
  sort: Sort;
  n: number;
  cursor?: string;
}

export interface PanelHit {
  id: string;
  kind: string;
  within: readonly { id: string; kind: string }[];
  snippet: string;
  at: number;
  thing: Thing;
}

export interface SearchPanelNeeds {
  search: (q: PanelQuery) => Promise<{ hits: readonly PanelHit[]; next: string | null }>;
  /** The query typed in the box, null for none. */
  query: { get: () => { text: string; filters: PanelQuery["filters"] } | null; set: (q: null) => void };
  /** The space searched when the query names no channel: the whole server, or every conversation. */
  scope: () => string | null;
  /** A container's name, as the viewer sees it. */
  nameOf: (container: string) => string;
  hitUrl: (hit: PanelHit) => string | null;
}

const SORTS: { id: Sort; label: string }[] = [
  { id: "newest", label: "Newest" },
  { id: "oldest", label: "Oldest" },
  { id: "relevance", label: "Most relevant" },
];

export function searchPanel(o: SearchPanelOptions, n: SearchPanelNeeds) {
  return { draw: () => <SearchPanel o={o} n={n} /> };
}

function SearchPanel(props: { o: SearchPanelOptions; n: SearchPanelNeeds }) {
  const { o, n } = props;
  const [sort, setSort] = useState<Sort>("newest");
  const asked = n.query.get();
  const scope = n.scope();
  const q: PanelQuery | null =
    asked === null ? null : { text: asked.text, sort, n: o.n, filters: { kinds: ["message"], ...asked.filters, ...(asked.filters.in === undefined && scope !== null ? { in: [scope] } : {}) } };
  const pages = usePages(n.search, q);
  if (asked === null) return null;
  return (
    <aside class="search-panel" aria-label="Search results">
      <header class="search-panel-head">
        <h2 class="search-panel-count">{pages.state === "ready" ? `${String(pages.hits.length)}${pages.more === null ? "" : "+"} ${pages.hits.length === 1 ? "result" : "results"}` : "Searching…"}</h2>
        <div class="search-panel-sorts" role="radiogroup" aria-label="Sort">
          {SORTS.map((s) => (
            <button key={s.id} type="button" role="radio" class="search-panel-sort" aria-checked={sort === s.id} onClick={() => { setSort(s.id); }}>
              {s.label}
            </button>
          ))}
        </div>
        <button type="button" class="close" aria-label="Close search" onClick={() => { n.query.set(null); }} />
      </header>
      {pages.state === "error" && <p class="problem" role="alert">Couldn't search: {pages.message}</p>}
      {pages.state === "ready" && pages.hits.length === 0 && <p class="empty">No results. Try other words or fewer filters.</p>}
      {pages.state === "ready" && (
        <ol class="search-panel-hits">
          {pages.hits.map((h) => {
            const who = owner(h.thing);
            const where = h.within[0];
            const url = n.hitUrl(h);
            return (
              <li key={h.id} class="search-panel-hit">
                {where !== undefined && <p class="search-panel-where" data-kind={where.kind}>{n.nameOf(where.id)}</p>}
                <article class="search-panel-message">
                  <Avatar id={who.id} name={who.name} size={32} />
                  <span class="search-panel-name">{who.name}</span>
                  <Time at={h.at} as="clock" />
                  <p class="search-panel-snippet">{h.snippet}</p>
                  {url !== null && (
                    <a class="search-panel-jump" href={url}>
                      Jump
                    </a>
                  )}
                </article>
              </li>
            );
          })}
        </ol>
      )}
      {pages.state === "ready" && pages.more !== null && (
        <button type="button" class="search-more" disabled={pages.fetching} onClick={pages.more}>
          {pages.fetching ? "Loading…" : "More results"}
        </button>
      )}
    </aside>
  );
}
