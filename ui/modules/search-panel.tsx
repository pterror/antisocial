/**
 * The results of a chat's message search, in a panel beside the conversation: newest first, each
 * with where it was said and a link that goes to it.
 */
import { For, Show } from "solid-js";
import type { Key, Row } from "../../client/index.ts";
import { Avatar, Time } from "../../public/common.tsx";
import { opt, options } from "../../public/space/options.ts";
import { createPages } from "../../public/space/pages.ts";
import type { Query } from "../compose.tsx";
import { called, when, words } from "../item.ts";
import type { Shown } from "../people.ts";

export const searchPanelOptions = options({
  /** How many are asked for at once. */
  n: opt.int(25),
});

export type SearchPanelOptions = ReturnType<typeof searchPanelOptions.decode>;

export interface PanelQuery extends Query {
  n: number;
  cursor?: string;
}

export interface PanelHit {
  row: Row;
  /** Where it was said, as far as that's known. */
  where: { name: string; kind: string; url: string } | null;
}

export interface SearchPanelNeeds {
  search: (q: PanelQuery) => Promise<{ hits: readonly PanelHit[]; next: string | null }>;
  /** The query typed in the box, null for none. */
  query: { get: () => Query | null; set: (q: null) => void };
  who: (id: Key) => Shown;
}

export function searchPanel(o: SearchPanelOptions, n: SearchPanelNeeds) {
  return { draw: () => <SearchPanel o={o} n={n} /> };
}

function SearchPanel(props: { o: SearchPanelOptions; n: SearchPanelNeeds }) {
  const { o, n } = props;
  const pages = createPages(n.search, () => {
    const q = n.query.get();
    return q === null ? null : { ...q, n: o.n };
  });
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
                    const who = () => n.who(h.row.item?.author ?? "");
                    return (
                      <li class="search-panel-hit">
                        {h.where !== null && (
                          <p class="search-panel-where" data-kind={h.where.kind}>
                            {h.where.name}
                          </p>
                        )}
                        <article class="search-panel-message">
                          <Avatar id={who().id} name={who().name} size={32} src={who().picture} />
                          <span class="search-panel-name">{who().name}</span>
                          <Time at={when(h.row.item)} as="clock" />
                          <p class="search-panel-snippet">{words(h.row.item) || called(h.row.item)}</p>
                          {h.where !== null && (
                            <a class="search-panel-jump" href={h.where.url}>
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
