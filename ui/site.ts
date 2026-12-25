/**
 * What a site is: a made-up domain, the pages at its addresses, and the composition each is drawn
 * with. It has no behavior of its own. One directory in `sites/` each, with an `index.tsx`.
 */
import type { Client, Json, Key, Row } from "../client/index.ts";
import type { SiteMark } from "../public/logos.tsx";
import type { Composition } from "../src/composition.ts";

/** Where a view leads: another space on the site, a place or an item in this one, a person, a named page. */
export interface Links {
  space: (id: Key) => string;
  sub: (id: Key) => string;
  /** A place in any space of the site, the viewer's own conversations being in the viewer, and an item to go to in it. */
  at: (space: Key, sub: Key, item?: Key) => string;
  /** Where an item is shown: on its own, or in the list it is in. */
  focus: (item: Key) => string;
  /** Back from an item opened on its own to the list it's in. */
  up: () => string;
  /** A person's page on this site, or null where people have none (they have a card). */
  person: (id: Key) => string | null;
  /** Where whoever has an invitation's code comes in by it. Absent where the site's places have no such links. */
  invite?: (code: string) => string;
  /** A page of the site by name (`home`, `explore`, …), or null where it has none. */
  named: (name: string) => string | null;
  /** Results on this site for some words, under one of the results' tabs. Absent where searching leads to another site. */
  search?: (words: string, tab: string | null) => string;
  /** What the address asks to be found, if it does. */
  asked?: { words: string; tab: string | null };
}

/** What one address shows. */
export interface Plan {
  /** The name its arrangement is kept under, and stylesheets know it by. */
  preset: string;
  composition: Composition;
  /** The space, by its key, `me` for the viewer themselves, the one that a setting of theirs holds, or the first there is, by name, of a kind they're in. */
  space: string | { setting: string } | { first: string };
  /** What of it: a place in it, or the first that `first` finds; null shows none. */
  shown: Key | null;
  /** Chooses what's shown where the address says only the space, from the views' answers. Null while they're not in. */
  first?: (space: Key, ctx: { client: Client; setting: (key: string, about?: Key) => Json | undefined }) => () => Key | null | undefined;
  /** For what's shown being of a kind drawn its own way: a forum in a server. */
  inner?: (shown: Row) => Composition | null;
  /** An item opened on its own, in place of the list. */
  focus: Key | null;
  /** An item for the list to go to, and mark. */
  at?: Key | null;
  page: string | null;
  /** Whether a page that's the viewer's own (`me`) is drawn for a visitor too, who has nothing on it: one that leads to what others made. */
  visitors?: boolean;
  /** Made for the space where only that's known: one that isn't in the address. */
  links: Links | ((space: Key) => Links);
  title: (space: string, shown: string) => string;
}

export interface Site {
  host: string;
  name: string;
  mark: SiteMark;
  /** Where it is among the sites on a new tab, lowest first. */
  rank: number;
  settings?: string;
  /** What's at an address of it; null for one that isn't. `me` is `NOBODY` for a visitor. */
  at: (url: URL, me: Key) => Plan | null;
  /**
   * The address where it shows something, by that thing and what it's in, nearest first; null for
   * what it doesn't show. Whoever leads to things of any kind (a search over everything) asks each site.
   */
  shows?: (chain: readonly Row[]) => string | null;
  /** The address of what it finds everywhere for some words, for a site that searches; other sites and the address bar lead there. */
  search?: (words: string) => string;
}
