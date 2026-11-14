/**
 * Rummage, the search engine for the whole world: a home with one box, and results under tabs. Its
 * results are the searcher's own: only what the persona browsing may read. Built from the same
 * search modules the sites use, wired here by hand.
 */
import { useMemo } from "preact/hooks";
import type { Json } from "../src/actions.ts";
import { world, type Session } from "./api.ts";
import { hitUrl } from "./search-links.ts";
import { decodeSearchBox, searchBox } from "./space/modules/search-box.tsx";
import { decodeSearchResults, searchResults, type SearchHit } from "./space/modules/search-results.tsx";
import { useTitle } from "./title.ts";
import { go, toUrl } from "./urls.ts";

/** Rummage's mark: a lens over three stacked, offset cards, the way one turns things over looking. Original artwork. */
export function RummageMark(props: { size: number }) {
  return (
    <svg class="rummage-mark" width={props.size} height={props.size} viewBox="0 0 48 48" aria-hidden="true">
      <rect x="6" y="9" width="22" height="16" rx="3" transform="rotate(-12 17 17)" fill="#f2b33d" />
      <rect x="9" y="12" width="22" height="16" rx="3" transform="rotate(-4 20 20)" fill="#e2763a" />
      <rect x="12" y="15" width="22" height="16" rx="3" transform="rotate(6 23 23)" fill="#c2455a" />
      <circle cx="27" cy="25" r="10" fill="rgb(255 255 255 / .55)" stroke="#2c2340" stroke-width="3.5" />
      <path d="M34.5 32.5 L42 40" stroke="#2c2340" stroke-width="5" stroke-linecap="round" />
      <path d="M22 21.5a6 6 0 0 1 6-2.5" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" />
    </svg>
  );
}

const TABS: Json[] = [
  { id: "all", label: "All", show: "web" },
  { id: "people", label: "People", kinds: ["being"], show: "people" },
  { id: "posts", label: "Posts", kinds: ["message"], show: "web", sort: "newest" },
  { id: "places", label: "Places", kinds: ["place.server", "place.channel", "community", "page", "journal", "database"], show: "places" },
  { id: "images", label: "Images", has: ["image"], show: "grid" },
];

export function Rummage(props: { s: Session; q: string | null; tab: string | null }) {
  const data = useMemo(() => world(props.s), [props.s.device, props.s.as]);
  useTitle(props.q === null ? "Rummage" : `${props.q} - Rummage`);
  const link = (text: string, tab: string | null = null) => toUrl({ app: "search", q: text, tab });
  const box = useMemo(
    () =>
      searchBox(decodeSearchBox({ label: "Rummage through everything you can see", suggest: true }), {
        search: data.search,
        initial: () => props.q ?? "",
        linkTo: (text) => link(text),
        person: (id) => toUrl({ app: "profile", id }),
        go,
      }),
    [data, props.q],
  );
  const results = useMemo(
    () =>
      searchResults(decodeSearchResults({ tabs: TABS, n: 10, empty: "Nothing you can see matches that." }), {
        search: data.search,
        query: () => (props.q === null ? null : { text: props.q, tab: props.tab }),
        linkTo: (text, tab) => link(text, tab),
        scope: () => null,
        hitUrl: (h: SearchHit) => hitUrl(h),
        drawItem: () => <></>,
        blob: data.blob,
        me: data.me,
      }),
    [data, props.q, props.tab],
  );
  if (props.q === null) {
    return (
      <div class="rummage" data-page="home">
        <header class="rummage-brand">
          <RummageMark size={72} />
          <h1 class="rummage-name">Rummage</h1>
        </header>
        {box.draw()}
        <p class="rummage-note">Finds only what this persona may read.</p>
      </div>
    );
  }
  return (
    <div class="rummage" data-page="results">
      <header class="rummage-top">
        <a class="rummage-home" href={toUrl({ app: "search", q: null, tab: null })} aria-label="Rummage home">
          <RummageMark size={34} />
          <span class="rummage-name">Rummage</span>
        </a>
        {box.draw()}
      </header>
      <main class="rummage-results">{results.draw()}</main>
    </div>
  );
}
