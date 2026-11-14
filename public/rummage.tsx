/**
 * Rummage, the search engine for the whole world: a home with one box, and results under tabs. Its
 * results are the searcher's own: only what the persona browsing may read. Built from the same
 * search modules the sites use, wired here by hand.
 */
import { Show } from "solid-js";
import type { Json } from "../src/actions.ts";
import { world, type Session } from "./api.ts";
import { hitUrl } from "./search-links.ts";
import { decodeSearchBox, searchBox } from "./space/modules/search-box.tsx";
import { decodeSearchResults, searchResults, type SearchHit } from "./space/modules/search-results.tsx";
import { Logo } from "./logos.tsx";
import { placePicture } from "./space/people.ts";
import { useTitle } from "./title.ts";
import { go, toUrl } from "./urls.ts";

export function RummageMark(props: { size: number }) {
  return <Logo mark="rummage" size={props.size} />;
}

const TABS: Json[] = [
  { id: "all", label: "All", show: "web" },
  { id: "people", label: "People", kinds: ["being"], show: "people" },
  { id: "posts", label: "Posts", kinds: ["message"], show: "web", sort: "newest" },
  { id: "places", label: "Places", kinds: ["place.server", "place.channel", "community", "page", "journal", "database"], show: "places" },
  { id: "images", label: "Images", has: ["image"], show: "grid" },
];

export function Rummage(props: { s: Session; q: string | null; tab: string | null }) {
  const data = () => world(props.s);
  useTitle(() => (props.q === null ? "Rummage" : `${props.q} - Rummage`));
  const link = (text: string, tab: string | null = null) => toUrl({ app: "search", q: text, tab });
  const box = (q: string) =>
    searchBox(decodeSearchBox({ label: "Rummage through everything you can see", suggest: true }), {
      search: (query) => data().search(query),
      initial: () => q,
      linkTo: (text) => link(text),
      person: (id) => toUrl({ app: "profile", id }),
      go,
      avatarOf: (who) => (who.avatar === undefined ? null : data().picture(who.avatar)),
    }).draw();
  return (
    <Show
      when={props.q}
      keyed
      fallback={
        <main class="rummage" data-page="home">
          <header class="rummage-brand">
            <RummageMark size={72} />
            <h1 class="rummage-name">Rummage</h1>
          </header>
          {box("")}
          <p class="rummage-note">Finds only what this persona may read.</p>
        </main>
      }
    >
      {(q) => {
        const results = searchResults(decodeSearchResults({ tabs: TABS, n: 10, empty: "Nothing you can see matches that." }), {
          search: (query) => data().search(query),
          query: () => ({ text: q, tab: props.tab }),
          linkTo: (text, tab) => link(text, tab),
          scope: () => null,
          hitUrl: (h: SearchHit) => hitUrl(h),
          drawItem: () => null,
          blob: (scope, prop) => data().blob(scope, prop),
          me: () => data().me(),
          avatarOf: (who) => (who.avatar === undefined ? null : data().picture(who.avatar)),
          pictureOf: (t) => placePicture(t, data().me(), { picture: (p) => data().picture(p), avatarOf: (who) => (who.avatar === undefined ? null : data().picture(who.avatar)) }),
        });
        return (
          <div class="rummage" data-page="results">
            <header class="rummage-top">
              <h1 class="rummage-heading">
                <a class="rummage-home" href={toUrl({ app: "search", q: null, tab: null })} aria-label="Rummage home">
                  <RummageMark size={34} />
                  <span class="rummage-name">Rummage</span>
                </a>
              </h1>
              {box(q)}
            </header>
            <main class="rummage-results">{results.draw()}</main>
          </div>
        );
      }}
    </Show>
  );
}
