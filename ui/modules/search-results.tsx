/**
 * What's found for the words the address carries, under tabs that each ask a different question:
 * people, posts, places, pictures. Each tab is options; the module draws whichever is chosen.
 */
import { For, Match, Show, Switch, type JSX } from "solid-js";
import type { Json, Key, Row } from "../../client/index.ts";
import { Avatar } from "../../public/common.tsx";
import { opt, options } from "../../public/space/options.ts";
import { called, topic, words } from "../item.ts";
import type { Results, Search } from "../parts/search.ts";
import { filesOf } from "./attachments.tsx";

const SHOWS = ["items", "web", "people", "places", "grid"] as const;
const FINDS = ["items", "posts", "said", "people", "places"] as const;

export interface SearchTab extends Search {
  id: string;
  label: string;
  /** How what's found is drawn: as the site draws its items, as web results, as people, as places, or as a grid of pictures. */
  show: (typeof SHOWS)[number];
}

const tabsOf = (v: Json | undefined): SearchTab[] =>
  Array.isArray(v)
    ? v.flatMap((t) => {
        if (typeof t !== "object" || t === null || Array.isArray(t) || typeof t.id !== "string") return [];
        const has = Array.isArray(t.has) ? t.has.filter((h): h is "link" | "image" => h === "link" || h === "image") : [];
        return [{ id: t.id, label: typeof t.label === "string" ? t.label : t.id, find: FINDS.find((f) => f === t.find) ?? "items", has, sort: t.sort === "top" ? ("top" as const) : ("newest" as const), show: SHOWS.find((s) => s === t.show) ?? "items" }];
      })
    : [];

export const searchResultsOptions = options({
  /** Each an id, a label, what it finds (`find`, `has`), its order (`sort`) and how that's drawn (`show`). */
  tabs: opt.json<SearchTab[]>([{ id: "top", label: "Top", find: "items", has: [], sort: "newest", show: "items" }], tabsOf),
  /** How many at a time. */
  n: opt.int(20),
  empty: opt.text("No results."),
  /** Words it always asks, drawn without the address asking any (a page's standing list; "" for what's lately there); null to ask the address's. */
  text: opt.textOrNone(),
});

export type SearchResultsOptions = ReturnType<typeof searchResultsOptions.decode>;

export interface SearchResultsNeeds {
  search: (ask: () => (Search & { words: string }) | null, n: number) => Results;
  /** What the address asks, or null when nothing was searched. */
  asked: () => { words: string; tab: string | null } | null;
  /** These results for other words or another tab. */
  linkTo: (words: string, tab: string) => string | null;
  /** Where a thing is shown, if anywhere; undefined while that isn't known. */
  address: (row: Row) => string | null | undefined;
  /** An item as the site draws it. */
  drawItem: (row: Row, depth: number) => JSX.Element;
  who: (id: Key) => { name: string; picture: string | null };
  /** With its sign; empty while it isn't known. */
  handle: (id: Key) => string;
  /** Where a file's bytes are served. */
  src: (file: Key) => string;
  /** Where the picture a place is shown by is served, or null for its initial. */
  pictureOf: (place: Row) => string | null;
}

export function searchResults(o: SearchResultsOptions, n: SearchResultsNeeds) {
  return { draw: () => <SearchResults o={o} n={n} /> };
}

function SearchResults(props: { o: SearchResultsOptions; n: SearchResultsNeeds }) {
  const { o, n } = props;
  const at = () => {
    const asked = o.text === null ? n.asked() : { words: o.text, tab: null };
    const tab = o.tabs.find((t) => t.id === asked?.tab) ?? o.tabs[0];
    return asked === null || tab === undefined ? null : { asked, tab };
  };
  const results = n.search(() => { const a = at(); return a === null ? null : { words: a.asked.words, find: a.tab.find, has: a.tab.has, sort: a.tab.sort }; }, o.n);
  const found = () => { const r = results.rows(); return r.state === "ready" ? r.value : null; };
  const failed = () => { const r = results.rows(); return r.state === "error" ? r : null; };
  return (
    <Show when={at()}>
      {(a) => (
        <section class="search-results" aria-label="Search results" data-show={a().tab.show}>
          <Show when={o.tabs.length > 1}>
            <nav class="search-tabs" aria-label="Kinds of result">
              <ul role="tablist">
                <For each={o.tabs}>
                  {(t) => (
                    <li role="presentation">
                      <a role="tab" class="search-tab" href={n.linkTo(a().asked.words, t.id) ?? undefined} aria-selected={t.id === a().tab.id}>
                        {t.label}
                      </a>
                    </li>
                  )}
                </For>
              </ul>
            </nav>
          </Show>
          <Switch>
            <Match when={results.rows().state === "loading"}>
              <p class="loading" role="status">Searching…</p>
            </Match>
            <Match when={failed()}>
              {(f) => <p class="problem" role="alert">Couldn't search: {f().message}</p>}
            </Match>
            <Match when={found()}>
              {(rows) => (
                <>
                  <Show when={rows().length > 0} fallback={<p class="empty">{o.empty}</p>}>
                    <Hits show={a().tab.show} rows={rows()} n={n} />
                  </Show>
                  <Show when={results.more()}>
                    {(more) => (
                      <button type="button" class="search-more" disabled={results.fetching()} onClick={() => { more()(); }}>
                        {results.fetching() ? "Loading…" : "More results"}
                      </button>
                    )}
                  </Show>
                </>
              )}
            </Match>
          </Switch>
        </section>
      )}
    </Show>
  );
}

function Hits(props: { show: SearchTab["show"]; rows: readonly Row[]; n: SearchResultsNeeds }) {
  const { n } = props;
  return (
    <Switch>
      <Match when={props.show === "items"}>
        <ol class="search-items items" aria-label="Results">
          <For each={props.rows}>{(r) => <li>{n.drawItem(r, 0)}</li>}</For>
        </ol>
      </Match>
      <Match when={props.show === "web"}>
        <ol class="search-web">
          <For each={props.rows}>{(r) => <WebHit row={r} n={n} />}</For>
        </ol>
      </Match>
      <Match when={props.show === "people"}>
        <ul class="search-people">
          <For each={props.rows}>
            {(r) => (
              <li class="search-person">
                <a href={n.address(r) ?? undefined}>
                  <Avatar id={r.thing} name={called(r.item)} size={44} src={n.who(r.thing).picture} />
                  <span class="search-person-name">{called(r.item)}</span>
                  <span class="search-person-handle">{n.handle(r.thing)}</span>
                  <Show when={words(r.item) !== ""}>
                    <span class="search-person-bio">{words(r.item)}</span>
                  </Show>
                </a>
              </li>
            )}
          </For>
        </ul>
      </Match>
      <Match when={props.show === "places"}>
        <ul class="search-places">
          <For each={props.rows}>
            {(r) => (
              <li class="search-place">
                <a href={n.address(r) ?? undefined}>
                  <Avatar id={r.thing} name={called(r.item)} size={36} src={n.pictureOf(r)} />
                  <span class="search-place-name">{called(r.item)}</span>
                  <Show when={topic(r.item) !== ""}>
                    <span class="search-place-topic">{topic(r.item)}</span>
                  </Show>
                </a>
              </li>
            )}
          </For>
        </ul>
      </Match>
      <Match when={props.show === "grid"}>
        <ul class="search-grid">
          <For each={props.rows}>
            {(r) => (
              <li>
                <a href={n.address(r) ?? undefined} aria-label={firstLine(words(r.item)) || "A picture"}>
                  <Show when={filesOf(r).find((f) => f.type.startsWith("image/") && f.ready)} fallback={<span class="search-grid-text">{firstLine(words(r.item))}</span>}>
                    {(f) => <img src={n.src(f().id)} alt={f().alt || words(r.item)} loading="lazy" />}
                  </Show>
                </a>
              </li>
            )}
          </For>
        </ul>
      </Match>
    </Switch>
  );
}

function WebHit(props: { row: Row; n: SearchResultsNeeds }) {
  const { n } = props;
  const url = () => n.address(props.row) ?? null;
  const by = () => props.row.item?.author ?? null;
  const said = () => firstLine(words(props.row.item));
  const title = () => called(props.row.item) || (by() === null ? "" : said() === "" ? `${n.who(by() ?? "").name}: a post` : `${n.who(by() ?? "").name}: ${said()}`);
  return (
    <li class="search-hit">
      <span class="search-hit-site">{((u) => (u === null ? "" : new URL(u).host))(url())}</span>
      <a class="search-hit-title" href={url() ?? undefined}>
        {title()}
      </a>
      <Show when={words(props.row.item) !== "" && !title().endsWith(words(props.row.item))}>
        <p class="search-hit-snippet">{snippet(words(props.row.item))}</p>
      </Show>
    </li>
  );
}

const cut = (t: string, most: number): string => (t.length > most ? `${t.slice(0, most)}…` : t);
const firstLine = (t: string): string => cut(t.split("\n")[0] ?? "", 70);
const snippet = (t: string): string => cut(t, 180);
