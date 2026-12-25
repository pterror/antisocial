/** Jotter: the viewer's notebook, a page at each address, and the graph of them where none is chosen. */
import type { Key } from "../../../client/index.ts";
import { NOTEBOOK } from "../../blocks/pages.ts";
import type { Links, Plan, Site } from "../../site.ts";
import { NOTES } from "./presets.ts";

const HOST = "jotter.notes";
const HOME = `https://${HOST}/`;
const page = (id: Key): string => `${HOME}${encodeURIComponent(id)}`;

const links: Links = {
  space: () => HOME,
  sub: page,
  at: (_space, sub) => page(sub),
  focus: page,
  up: () => HOME,
  person: () => null,
  named: (name) => (name === "home" ? HOME : null),
};

const site: Site = {
  host: HOST,
  name: "Jotter",
  mark: "jotter",
  rank: 5,
  at(url): Plan | null {
    const [shown = null, ...rest] = url.pathname.split("/").filter((p) => p !== "").map(decodeURIComponent);
    if (rest.length > 0) return null;
    return { preset: "notes", composition: NOTES, space: { setting: NOTEBOOK }, shown, focus: null, page: null, links, title: () => "Jotter" };
  },
};

export default site;
