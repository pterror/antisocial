/** Threadhouse: a forum. A community is the same as anywhere else; here it's what's said in it directly, under titles, that's shown. */
import type { Key } from "../../../client/index.ts";
import type { Links, Plan, Site } from "../../site.ts";
import { FORUM, INVITED } from "./presets.ts";

const HOST = "threadhouse.forum";
const at = (...path: string[]): string => `https://${HOST}/${path.map(encodeURIComponent).join("/")}`;
const community = (id: Key): string => at("c", id);
const post = (space: Key, id: Key): string => at("c", space, id);

const links = (here: Key): Links => ({
  space: community,
  sub: community,
  at: (space, _sub, item) => (item === undefined ? community(space) : post(space, item)),
  focus: (item) => post(here, item),
  up: () => community(here),
  person: () => null,
  invite: (code) => at("invite", code),
  named: (name) => (name === "home" ? at() : null),
});

const site: Site = {
  host: HOST,
  name: "Threadhouse",
  mark: "threadhouse",
  rank: 3,
  at(url): Plan | null {
    const [a, b, c, ...rest] = url.pathname.split("/").filter((p) => p !== "").map(decodeURIComponent);
    if (rest.length > 0) return null;
    if (a === "invite" && b !== undefined && c === undefined) return { preset: "invite", composition: INVITED, space: "me", shown: null, focus: null, page: `invite/${b}`, links: links(""), title: () => "You've been invited · Threadhouse" };
    const space = a === undefined ? { first: "community" } : a === "c" && b !== undefined ? b : null;
    if (space === null) return null;
    return { preset: FORUM.preset, composition: FORUM, space, shown: null, first: (here) => () => here, focus: c ?? null, page: a === undefined ? "home" : null, links, title: (name) => `${name} · Threadhouse` };
  },
  /** A post in a community and what's said under it; what's in a community's channel is elsewhere. */
  shows: (chain) => {
    const at = chain.findIndex((x) => x.item?.is?.community !== undefined);
    const space = chain[at]?.thing;
    const [it] = chain;
    if (it === undefined || space === undefined || chain.slice(0, at).some((x) => x.item?.is?.channel !== undefined)) return null;
    return at === 0 ? community(space) : post(space, it.thing);
  },
};

export default site;
