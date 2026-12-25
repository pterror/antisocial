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
}

/** What one address shows. */
export interface Plan {
  /** The name its arrangement is kept under, and stylesheets know it by. */
  preset: string;
  composition: Composition;
  /** The space, by its key, `me` for the viewer themselves, or the one that a setting of theirs holds. */
  space: string | { setting: string };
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
  links: Links;
  title: (space: string, shown: string) => string;
}

export interface Site {
  host: string;
  name: string;
  mark: SiteMark;
  /** Where it is among the sites on a new tab, lowest first. */
  rank: number;
  settings?: string;
  /** What's at an address of it; null for one that isn't. */
  at: (url: URL, me: Key) => Plan | null;
}
