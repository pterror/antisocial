/** What goes over the wire, as `server/PROTOCOL.md` has it. */

export type Json = string | number | boolean | null | Json[] | { [key: string]: Json };
/** Of a thing or a person: a UUID that never changes. */
export type Key = string;
/** The key of the world itself, what's said about everything is about (`db/migrations/0001_things.sql`). */
export const WORLD: Key = "00000000-0000-0000-0000-000000000001";
/** Who a client is that nobody signed in to: it reads what anyone may see, and does nothing. */
export const NOBODY: Key = "00000000-0000-0000-0000-000000000000";
export type Args = Readonly<Record<string, Json | undefined>>;

/** What someone has said about a thing themselves; the fact's other columns come with it (`emoji`, `value`). */
export type Mark = { what: string; at: string } & Record<string, Json>;

/** What a thing is, says and counts, as someone who may see it does. What's empty isn't there. */
export interface Item {
  author: Key | null;
  made_at: string;
  /** When its author says it's from, where that's another time. */
  dated?: string | null;
  /** Of a copy that says what it did: `author` and `made_at` are those of the words, and whose it is now is who made it. */
  copied?: { readonly by: Key; readonly at: string };
  /** A row for each kind the thing is, by the kind's name, and a list of rows for each fact that goes along with it. A kind may be one nobody here has heard of. */
  is?: Readonly<Record<string, Readonly<Record<string, Json>>>>;
  counts?: Readonly<Record<string, number | readonly [number, number]>>;
  mine?: readonly Mark[];
  refers?: readonly { how: string; to: Key }[];
  parts?: readonly Row[];
  sealed?: Readonly<Record<string, Json>>;
  /** What's in it, to choose by: `link`, `image`, `poll` and so on. */
  has?: readonly string[];
  /** It was removed, and only its place is kept, since something of others' hangs from it. */
  removed?: { readonly by: "author" | "other"; readonly at: string };
}

/** A thing where it is. Without `item`, whoever asks may know that something is there and not what. */
export interface Row {
  thing: Key;
  /** When it arrived, in microseconds since 1970: only ever larger within a place. */
  pos: number;
  rank?: string | null;
  actor?: Key | null;
  shares?: boolean;
  quiet?: boolean;
  held?: boolean;
  until?: string | null;
  /** Where it is, in views of several places. */
  place?: Key;
  /** What it's ordered by, in a ranking. */
  score?: number;
  /** Where it was found by words: what it says around them, each between U+0002 and U+0003. */
  excerpt?: string;
  /** Whether `is.said.body` is only the excerpt. */
  cut?: boolean;
  item?: Item;
  /** Only on this side: the request that will have put it here, while the server has not said so. */
  waiting?: string;
}

export interface Person {
  person: Key;
  name: string;
  /** A thing with a picture's bytes. */
  picture: Key | null;
  place?: Key | null;
  profile?: Key | null;
}

export interface Around {
  person: Key;
  name: string;
  picture: Key | null;
  doing: string;
  since: number;
}

export interface Hello {
  connection: string;
  person: Key | null;
  /** The server's clock, in microseconds since 1970. */
  now: number;
  /** How many of a place's newest rows a view of it follows. */
  keep: number;
  max_rows: number;
  max_message: number;
  max_views: number | null;
  max_now: number;
  max_file: number | null;
  request_days: number;
  now_every: number;
  ping_every: number;
}

export interface Refusal {
  code: string;
  /** Words for people. */
  why: string;
}

type AnyRow = Readonly<Record<string, Json>>;

export interface Answer {
  view: number;
  refused?: Refusal;
  whole?: boolean;
  tail?: boolean;
  rows?: readonly (readonly [string, string, AnyRow])[];
  gone?: readonly string[];
  order?: readonly string[];
  people?: readonly Person[];
  places?: readonly Key[];
}

/** What the server says that isn't an answer to a view. Each happened to a thing or a place, not in a view. */
export type Change =
  | ({ in: Key; people?: readonly Person[] } & Row)
  | { out: Key; thing: Key }
  | { gone: Key }
  | ({ thing: Key; people?: readonly Person[] } & Partial<Omit<Item, "is">> & { is?: Readonly<Record<string, Readonly<Record<string, Json>> | null>> })
  | { mine: Key; marks: readonly Mark[] }
  | { people: readonly Person[] }
  | { new: Key; thing: Key; pos: number; actor: Key | null; quiet: boolean; refers?: Item["refers"] };

export const NOT_NOW = "AN503";
