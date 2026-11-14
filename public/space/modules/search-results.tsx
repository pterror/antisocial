/**
 * Search results for the query the route carries, under tabs that each ask a different question:
 * Top / Latest / People / Media on a timeline, Posts / Communities / Comments on a forum, accounts and
 * tags on photos, and the engine's own tabs. Each tab is options; the module draws whichever is chosen.
 */
import { identityOf } from "../identity.tsx";
import { createSignal, For, Match, Show, Switch, type JSX } from "solid-js";
import type { Thing } from "../../things.ts";
import { Avatar, handle, pictureUrl } from "../../common.tsx";
import type { Picture } from "../../../src/kinds.ts";
import { Bad, get, type Obj } from "../options.ts";
import { nameIn } from "../people.ts";
import { createPages } from "../pages.ts";

type SearchSort = "relevance" | "newest" | "oldest" | "top";

export interface SearchQuery {
  text: string;
  filters: { from?: string[]; in?: string[]; has?: ("link" | "image" | "embed")[]; mentions?: string[]; kinds?: string[]; places?: string[]; before?: number; after?: number };
  sort: SearchSort;
  n: number;
  cursor?: string;
}

export interface SearchHit {
  id: string;
  kind: string;
  within: readonly { id: string; kind: string }[];
  snippet: string;
  thing: Thing;
}

/** Hits for a query, a page at a time; the answer may come late. */
export type Search = (q: SearchQuery) => Promise<{ hits: readonly SearchHit[]; next: string | null }>;

const SORTS = ["relevance", "newest", "oldest", "top"] as const;
const SHOWS = ["items", "web", "people", "places", "grid"] as const;
const HAS = ["link", "image", "embed"] as const;

export interface SearchTab {
  id: string;
  label: string;
  kinds: string[] | null;
  has: (typeof HAS)[number][];
  sort: SearchSort;
  /** How hits are drawn: as the platform draws its items, as web results, as people, as places, or as a grid of images. */
  show: (typeof SHOWS)[number];
  /** Only inside the space shown (this community, this vault). */
  scoped: boolean;
  /** Only items directly in places of these kinds (posts, not the replies under them); null for any. */
  places: string[] | null;
}

export interface SearchResultsOptions {
  tabs: SearchTab[];
  /** Sorts offered beside the tabs, besides the tab's own; none offers no choice. */
  sorts: SearchSort[];
  n: number;
  empty: string;
  /** Words it always asks, drawn without a route's question (a page's standing list); null to ask the route's. */
  text: string | null;
}

function decodeTab(v: unknown, i: number): SearchTab {
  if (typeof v !== "object" || v === null || Array.isArray(v)) throw new Bad(`tab ${String(i)} must be an object`);
  const o = v as Obj;
  const id = get.str(o, "id", "");
  if (id === "") throw new Bad(`tab ${String(i)} needs an id`);
  const kinds = o.kinds === undefined ? null : get.strs(o, "kinds", []);
  const places = o.places === undefined ? null : get.strs(o, "places", []);
  return { id, label: get.str(o, "label", id), kinds, places, has: get.someOf(o, "has", HAS, []), sort: get.oneOf(o, "sort", SORTS, "relevance"), show: get.oneOf(o, "show", SHOWS, "items"), scoped: get.bool(o, "scoped", false) };
}

export const decodeSearchResults = (o: Obj): SearchResultsOptions => {
  const raw = o.tabs ?? [{ id: "top", label: "Top" }];
  if (!Array.isArray(raw) || raw.length === 0) throw new Bad("tabs must be a non-empty list");
  return { tabs: raw.map(decodeTab), sorts: get.someOf(o, "sorts", SORTS, []), n: get.int(o, "n", 20), empty: get.str(o, "empty", "No results."), text: get.strOrNull(o, "text") };
};

export interface SearchResultsNeeds {
  search: Search;
  /** What the route asks: the words and the tab, or null when nothing was searched. */
  query: () => { text: string; tab: string | null } | null;
  /** The URL of these results for other words or another tab. */
  linkTo: (text: string, tab: string) => string;
  /** The space a scoped tab searches in. */
  scope: () => string | null;
  /** Where a hit lives, as a URL, if anywhere this viewer can go. */
  hitUrl: (hit: SearchHit) => string | null;
  /** An item as the platform draws it. */
  drawItem: (item: Thing, depth: number) => JSX.Element;
  blob: (item: string, prop: string) => string;
  me: () => string;
  /** Where a person's picture is served as this space shows them, or null for none. */
  avatarOf: (who: { id: string; avatar?: Picture }) => string | null;
  /** Where a picture a view names is served. */
  picture: (p: Picture) => string;
}

export function searchResults(o: SearchResultsOptions, n: SearchResultsNeeds) {
  return { draw: () => <SearchResults o={o} n={n} /> };
}

function SearchResults(props: { o: SearchResultsOptions; n: SearchResultsNeeds }) {
  const { o, n } = props;
  const [sort, setSort] = createSignal<SearchSort | null>(null);
  const at = () => {
    const asked = o.text === null ? n.query() : { text: o.text, tab: null };
    const tab = o.tabs.find((t) => t.id === asked?.tab) ?? o.tabs[0];
    return asked === null || tab === undefined ? null : { asked, tab };
  };
  const q = (): SearchQuery | null => {
    const a = at();
    if (a === null) return null;
    const { asked, tab } = a;
    const scope = n.scope();
    return {
      text: asked.text,
      sort: sort() ?? tab.sort,
      n: o.n,
      filters: { ...(tab.kinds === null ? {} : { kinds: tab.kinds }), ...(tab.places === null ? {} : { places: tab.places }), ...(tab.has.length === 0 ? {} : { has: tab.has }), ...(tab.scoped && scope !== null ? { in: [scope] } : {}) },
    };
  };
  const pages = createPages(n.search, q);
  const ready = () => {
    const p = pages();
    return p.state === "ready" ? p : null;
  };
  return (
    <Show when={at()}>
      {(a) => (
        <section class="search-results" aria-label="Search results" data-show={a().tab.show}>
          <Show when={o.tabs.length > 1 || o.sorts.length > 0}>
          <nav class="search-tabs" aria-label="Kinds of result">
            <ul role="tablist">
              <For each={o.tabs}>
                {(t) => (
                  <li role="presentation">
                    <a role="tab" class="search-tab" href={n.linkTo(a().asked.text, t.id)} aria-selected={t.id === a().tab.id}>
                      {t.label}
                    </a>
                  </li>
                )}
              </For>
            </ul>
            <Show when={o.sorts.length > 0}>
              <label class="search-sort">
                <span>Sort</span>
                <select value={sort() ?? a().tab.sort} onChange={(e) => { setSort(SORTS.find((s) => s === e.currentTarget.value) ?? null); }}>
                  <For each={o.sorts}>{(s) => <option value={s}>{SORT_NAMES[s]}</option>}</For>
                </select>
              </label>
            </Show>
          </nav>
          </Show>
          <Switch>
            <Match when={pages().state === "loading"}>
              <p class="loading" role="status">
                Searching…
              </p>
            </Match>
            <Match when={(() => { const p = pages(); return p.state === "error" ? p : null; })()}>
              {(failed) => (
                <p class="problem" role="alert">
                  Couldn't search: {failed().message}
                </p>
              )}
            </Match>
          </Switch>
          <Show when={ready()}>
            {(p) => (
              <>
                <Show when={p().hits.length > 0} fallback={<p class="empty">{o.empty}</p>}>
                  <Hits show={a().tab.show} hits={p().hits} n={n} />
                </Show>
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
        </section>
      )}
    </Show>
  );
}

const SORT_NAMES: Record<SearchSort, string> = { relevance: "Relevance", newest: "New", oldest: "Old", top: "Top" };

function Hits(props: { show: SearchTab["show"]; hits: readonly SearchHit[]; n: SearchResultsNeeds }) {
  const { n } = props;
  return (
    <Switch>
      <Match when={props.show === "items"}>
        <ol class="search-items items" aria-label="Results">
          <For each={props.hits}>{(h) => <li>{n.drawItem(h.thing, 0)}</li>}</For>
        </ol>
      </Match>
      <Match when={props.show === "web"}>
        <ol class="search-web">
          <For each={props.hits}>{(h) => <WebHit h={h} n={n} />}</For>
        </ol>
      </Match>
      <Match when={props.show === "people"}>
        <ul class="search-people">
          <For each={props.hits}>
            {(h) => {
              const b = identityOf(h.thing);
              return (
                <li class="search-person">
                  <a href={n.hitUrl(h) ?? undefined}>
                    <Avatar id={h.id} name={b?.name ?? h.thing.name ?? ""} size={44} src={n.avatarOf(b ?? { id: h.id })} />
                    <span class="search-person-name">{b?.name ?? h.thing.name}</span>
                    <span class="search-person-handle">{handle({ id: h.id, handle: b?.handle ?? null })}</span>
                    {b !== null && b.bio !== "" && <span class="search-person-bio">{b.bio}</span>}
                  </a>
                </li>
              );
            }}
          </For>
        </ul>
      </Match>
      <Match when={props.show === "places"}>
        <ul class="search-places">
          <For each={props.hits}>
            {(h) => (
              <li class="search-place" data-kind={h.kind}>
                <a href={n.hitUrl(h) ?? undefined}>
                  <Avatar id={h.id} name={nameIn(h.thing, n.me())} size={36} src={h.thing.typed?.kind === "place" ? pictureUrl(n.picture, h.thing.typed.icon) : null} />
                  <span class="search-place-name">{nameIn(h.thing, n.me())}</span>
                  {h.thing.typed?.kind === "place" && h.thing.typed.topic !== "" && <span class="search-place-topic">{h.thing.typed.topic}</span>}
                </a>
              </li>
            )}
          </For>
        </ul>
      </Match>
      <Match when={props.show === "grid"}>
        <ul class="search-grid">
          <For each={props.hits}>
            {(h) => (
              <li>
                <a href={n.hitUrl(h) ?? undefined} aria-label={h.snippet}>
                  {h.thing.typed?.kind === "message" && h.thing.typed.image !== null ? <img src={n.blob(h.id, "image")} alt={h.thing.typed.text} loading="lazy" /> : <span class="search-grid-text">{h.snippet}</span>}
                </a>
              </li>
            )}
          </For>
        </ul>
      </Match>
    </Switch>
  );
}

function WebHit(props: { h: SearchHit; n: SearchResultsNeeds }) {
  const { h, n } = props;
  const url = n.hitUrl(h);
  const title = h.thing.typed?.kind === "message" ? (h.thing.typed.title ?? (h.thing.owner?.name === undefined ? "A post" : `${h.thing.owner.name}: ${firstLine(h.thing.typed.text)}`)) : nameIn(h.thing, n.me());
  const host = url === null ? "" : new URL(url).host;
  return (
    <li class="search-hit" data-kind={h.kind}>
      <span class="search-hit-site">{host}</span>
      <a class="search-hit-title" href={url ?? undefined}>
        {title}
      </a>
      {h.snippet !== "" && h.snippet !== title && <p class="search-hit-snippet">{h.snippet}</p>}
    </li>
  );
}

const firstLine = (t: string) => {
  const line = t.split("\n")[0] ?? "";
  return line.length > 70 ? `${line.slice(0, 70)}…` : line;
};
