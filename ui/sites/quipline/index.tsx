/** Quipline: a microblog. */
import type { Key } from "../../../client/index.ts";
import type { Composition } from "../../../src/composition.ts";
import { isPerson, onPage } from "../../parts/chain.ts";
import { PEOPLE } from "../../parts/lists.ts";
import type { Links, Plan, Site } from "../../site.ts";
import { BOOKMARKS, EXPLORE, LIST, MESSAGES, MY_LISTS, NOTIFICATIONS, PROFILE, SETTINGS, TIMELINE } from "./presets.ts";

const HOST = "quipline.social";
const at = (...path: string[]): string => `https://${HOST}/${path.map(encodeURIComponent).join("/")}`;
const person = (id: Key): string => `https://${HOST}/@${encodeURIComponent(id)}`;
const post = (id: Key): string => at("post", id);
const list = (id: Key): string => at("i", "lists", id);
const talk = (id: Key): string => at("messages", id);

/** The pages of the viewer's own, by the names in their addresses. */
const PAGES: Readonly<Record<string, { composition: Composition; title: string }>> = {
  explore: { composition: EXPLORE, title: "Explore" },
  notifications: { composition: NOTIFICATIONS, title: "Notifications" },
  settings: { composition: SETTINGS, title: "Settings" },
  messages: { composition: MESSAGES, title: "Messages" },
  "i/bookmarks": { composition: BOOKMARKS, title: "Bookmarks" },
  "i/lists": { composition: MY_LISTS, title: "Lists" },
};
const NAMED: Readonly<Record<string, string>> = { home: at(), explore: at("explore"), notifications: at("notifications"), messages: at("messages"), bookmarks: at("i", "bookmarks"), lists: at("i", "lists"), settings: at("settings") };

const links = (me: Key): Links => ({
  // The lists are the only places of one's own that lead somewhere.
  space: list,
  sub: talk,
  at: (_space, sub) => talk(sub),
  focus: post,
  up: () => at(),
  person,
  named: (name) => (name === "profile" ? person(me) : (NAMED[name] ?? null)),
});

const site: Site = {
  host: HOST,
  name: "Quipline",
  mark: "quipline",
  rank: 1,
  settings: at("settings"),
  at(url, me): Plan | null {
    const [a, b, c, ...rest] = url.pathname.split("/").filter((p) => p !== "").map(decodeURIComponent);
    if (rest.length > 0) return null;
    const plan = (composition: Composition, more: Partial<Plan>): Plan => ({ preset: composition.preset, composition, space: "me", shown: null, focus: null, page: null, links: links(me), title: () => "Quipline", ...more });
    if (a === undefined) return plan(TIMELINE, { page: "home", title: () => "Home / Quipline" });
    if (a === "post" && b !== undefined && c === undefined) return plan(TIMELINE, { focus: b, visitors: true, title: () => "Post / Quipline" });
    if (a.startsWith("@") && a.length > 1 && b === undefined) {
      const who = a.slice(1);
      return plan(PROFILE, { space: who, shown: who, page: who === me ? "profile" : null, title: (name) => `${name} / Quipline` });
    }
    if (a === "i" && b === "lists" && c !== undefined) return plan(LIST, { space: c, page: "lists", title: (name) => `${name} / Quipline` });
    const [name, sub] = a === "i" ? [`i/${b ?? ""}`, c] : [a, b];
    const page = Object.hasOwn(PAGES, name) ? PAGES[name] : undefined;
    if (page === undefined || (sub !== undefined && name !== "messages") || (a !== "i" && c !== undefined)) return null;
    return plan(page.composition, { page: name.replace("i/", ""), shown: sub ?? null, title: () => `${page.title} / Quipline` });
  },
  shows: (chain) => {
    const [it] = chain;
    if (it === undefined) return null;
    if (isPerson(it.item)) return person(it.thing);
    if (it.item?.is?.list?.style === PEOPLE) return list(it.thing);
    return onPage(chain) ? post(it.thing) : null;
  },
};

export default site;
