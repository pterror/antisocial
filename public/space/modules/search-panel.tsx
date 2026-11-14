/**
 * The results of a chat's message search, in a panel beside the conversation: newest, oldest or
 * most relevant first, each with where it was said and a link that jumps to it.
 */
import { createSignal, For, Show } from "solid-js";
import type { Thing } from "../../things.ts";
import { Avatar, owner, Time } from "../../common.tsx";
import type { Picture } from "../../../src/kinds.ts";
import { get, type Obj } from "../options.ts";
import { createPages } from "../pages.ts";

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
  /** Where a person's picture is served as this space shows them, or null for none. */
  avatarOf: (who: { id: string; avatar?: Picture }) => string | null;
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
  const [sort, setSort] = createSignal<Sort>("newest");
  const q = (): PanelQuery | null => {
    const asked = n.query.get();
    const scope = n.scope();
    return asked === null ? null : { text: asked.text, sort: sort(), n: o.n, filters: { kinds: ["message"], ...asked.filters, ...(asked.filters.in === undefined && scope !== null ? { in: [scope] } : {}) } };
  };
  const pages = createPages(n.search, q);
  const ready = () => {
    const p = pages();
    return p.state === "ready" ? p : null;
  };
  return (
    <Show when={n.query.get() !== null}>
      <aside class="search-panel" aria-label="Search results">
        <header class="search-panel-head">
          <h2 class="search-panel-count">
            {(() => {
              const p = ready();
              return p === null ? "Searching…" : `${String(p.hits.length)}${p.more === null ? "" : "+"} ${p.hits.length === 1 ? "result" : "results"}`;
            })()}
          </h2>
          <div class="search-panel-sorts" role="radiogroup" aria-label="Sort">
            <For each={SORTS}>
              {(s) => (
                <button type="button" role="radio" class="search-panel-sort" aria-checked={sort() === s.id} onClick={() => { setSort(s.id); }}>
                  {s.label}
                </button>
              )}
            </For>
          </div>
          <button type="button" class="close" aria-label="Close search" onClick={() => { n.query.set(null); }} />
        </header>
        <Show when={(() => { const p = pages(); return p.state === "error" ? p : null; })()}>
          {(failed) => (
            <p class="problem" role="alert">
              Couldn't search: {failed().message}
            </p>
          )}
        </Show>
        <Show when={ready()}>
          {(p) => (
            <>
              <Show when={p().hits.length === 0}>
                <p class="empty">No results. Try other words or fewer filters.</p>
              </Show>
              <ol class="search-panel-hits">
                <For each={p().hits}>
                  {(h) => {
                    const who = owner(h.thing);
                    const where = h.within[0];
                    const url = n.hitUrl(h);
                    return (
                      <li class="search-panel-hit">
                        {where !== undefined && (
                          <p class="search-panel-where" data-kind={where.kind}>
                            {n.nameOf(where.id)}
                          </p>
                        )}
                        <article class="search-panel-message">
                          <Avatar id={who.id} name={who.name} size={32} src={n.avatarOf(who)} />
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
                  }}
                </For>
              </ol>
              <Show when={p().more}>
                {(more) => (
                  <button type="button" class="search-more" disabled={p().fetching} onClick={() => { more()(); }}>
                    {p().fetching ? "Loading…" : "More results"}
                  </button>
                )}
              </Show>
            </>
          )}
        </Show>
      </aside>
    </Show>
  );
}
