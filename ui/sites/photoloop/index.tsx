/** Photoloop: photos, videos and stories. Of what's on people's pages it shows the posts that have a picture or a video. */
import type { Key } from "../../../client/index.ts";
import type { Composition } from "../../../src/composition.ts";
import { isPerson, onPage } from "../../parts/chain.ts";
import { visualsOf } from "../../parts/photos.ts";
import type { Links, Plan, Site } from "../../site.ts";
import { PHOTOS, PROFILE, SETTINGS } from "./presets.ts";

const HOST = "photoloop.pics";
const HOME = `https://${HOST}/`;
const person = (id: Key): string => `${HOME}${encodeURIComponent(id)}/`;
const post = (id: Key): string => `${HOME}p/${encodeURIComponent(id)}/`;
const SETTINGS_AT = `${HOME}accounts/settings/`;

const links = (me: Key): Links => ({
  space: () => HOME, sub: () => HOME, at: () => HOME, up: () => HOME,
  focus: post,
  person,
  named: (name) => (name === "home" ? HOME : name === "profile" ? person(me) : name === "settings" ? SETTINGS_AT : null),
});

const site: Site = {
  host: HOST,
  name: "Photoloop",
  mark: "photoloop",
  rank: 4,
  settings: SETTINGS_AT,
  at(url, me): Plan | null {
    const [a, b, ...rest] = url.pathname.split("/").filter((p) => p !== "").map(decodeURIComponent);
    if (rest.length > 0) return null;
    const plan = (composition: Composition, more: Partial<Plan>): Plan => ({ preset: composition.preset, composition, space: "me", shown: null, focus: null, page: null, links: links(me), title: () => "Photoloop", ...more });
    if (a === undefined) return plan(PHOTOS, { page: "home" });
    if (a === "p") return b === undefined ? null : plan(PHOTOS, { focus: b, visitors: true });
    if (a === "accounts") return b === "settings" ? plan(SETTINGS, { page: "settings", title: () => "Settings • Photoloop" }) : null;
    if (b !== undefined) return null;
    return plan(PROFILE, { space: a, shown: a, page: a === me ? "profile" : null, title: (name) => `${name} • Photoloop photos` });
  },
  shows: (chain) => {
    const [it] = chain;
    if (it === undefined) return null;
    if (isPerson(it.item)) return person(it.thing);
    return onPage(chain) && visualsOf(it).length > 0 ? post(it.thing) : null;
  },
};

export default site;
