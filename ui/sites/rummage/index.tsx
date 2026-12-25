/** Rummage: a search engine over everything the viewer may see, on whichever site it is. */
import type { Composition } from "../../../src/composition.ts";
import { m, r } from "../../arrange.ts";
import type { Links, Plan, Site } from "../../site.ts";

const HOST = "rummage.search";
const HOME = `https://${HOST}/`;
const results = (words: string, tab: string | null): string => `${HOME}search?${new URLSearchParams(tab === null ? { q: words } : { q: words, tab }).toString()}`;

const box = (note: string | null) => m("search-box", { label: "Rummage through everything you can see", suggest: true, note });
const NOTHING = r("item", "column", []);

const FRONT: Composition = {
  preset: "rummage",
  layout: r("space", "column", [r("main", "column", [m("site-mark", { name: "Rummage", size: 72 }), box("Finds only what this persona may read.")], { landmark: "main" })]),
  item: NOTHING,
};

const RESULTS: Composition = {
  preset: "rummage-results",
  layout: r("space", "column", [
    r("top", "row", [m("site-mark", { name: "Rummage" }), box(null)], { landmark: "banner" }),
    r("main", "column", [m("search-results", {
      tabs: [
        { id: "all", label: "All", find: "items", show: "web" },
        { id: "people", label: "People", find: "people", show: "people" },
        { id: "posts", label: "Posts", find: "said", show: "web" },
        { id: "places", label: "Places", find: "places", show: "places" },
        { id: "images", label: "Images", find: "said", has: ["image"], show: "grid" },
      ],
      n: 10, empty: "Nothing you can see matches that.",
    })], { landmark: "main" }),
  ]),
  item: NOTHING,
};

const site: Site = {
  host: HOST,
  name: "Rummage",
  mark: "rummage",
  rank: 6,
  at(url): Plan | null {
    const path = url.pathname.split("/").filter((p) => p !== "").join("/");
    if (path !== "" && path !== "search") return null;
    const words = path === "" ? "" : (url.searchParams.get("q") ?? "").trim();
    const links: Links = {
      space: () => HOME, sub: () => HOME, at: () => HOME, focus: () => HOME, up: () => HOME, person: () => null,
      named: (name) => (name === "home" ? HOME : null),
      search: results,
      ...(words === "" ? {} : { asked: { words, tab: url.searchParams.get("tab") } }),
    };
    const composition = words === "" ? FRONT : RESULTS;
    return { preset: composition.preset, composition, space: "me", shown: null, focus: null, page: null, visitors: true, links, title: () => (words === "" ? "Rummage" : `${words} - Rummage`) };
  },
  search: (words) => results(words, null),
};

export default site;
