/**
 * What a being hasn't read yet. A read position is the being's own private data: the newest item it
 * has read in a place, kept as the prop `read:<place>` of its prefs thing, which no one else reads.
 * Moving a position is one `set` op there, made only when the reader reads; nothing is written per
 * message per reader.
 *
 * Counting reads a place's items newest first and stops at the read position, so it costs what is
 * unread (to `COUNTED` at most), not what the place holds. It counts only what this device holds:
 * a place it never fetched has nothing unread here.
 */
import type { Identity, State } from "./core.ts";
import { beingOf, type Device } from "./device.ts";
import { mentionCauses } from "./notifications.ts";
import { indexed, mentionWords } from "./search.ts";
import { profileOf } from "./views.ts";
import { READ } from "./read-position.ts";

/** The newest item a reader has read in a place, and the time its op claims (ms). */
export interface Position {
  item: string;
  at: number;
}

export interface Unread {
  /** Items after the read position that others wrote, counted to `COUNTED`. */
  unread: number;
  /** Whether more than `COUNTED` are unread. */
  more: boolean;
  /** How many of those mention the reader: by handle, a role they hold there, or everyone. */
  mentions: number;
  /** The oldest unread item, where a "new" line goes. */
  first: Position | null;
  /** When the first unread item says it was written (ms): its claimed time, else its op's. */
  since: number | null;
  read: Position | null;
  /** The newest item; reading to the end moves the position here. */
  newest: Position | null;
  /** For a place that holds places (a server): those of them with unread items. */
  places: string[];
}

/** Most unread items counted per place. */
export const COUNTED = 100;

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/** `being`'s read positions by place. Only prefs the being itself made count, so no one else can set where it has read to. */
export function positions(device: Device, being: string): Record<string, Position> {
  const id = device.world.state(being)?.props.prefs;
  const s = typeof id === "string" ? device.world.state(id) : undefined;
  if (s?.kind !== "prefs" || s.owner !== being) return {};
  const out: Record<string, Position> = {};
  for (const [k, v] of Object.entries(s.props)) if (k.startsWith(READ) && isObj(v) && typeof v.item === "string" && typeof v.at === "number") out[k.slice(READ.length)] = { item: v.item, at: v.at };
  return out;
}

const opAt = (s: State): number => s.history[0]?.at ?? 0;

/** What `reader` hasn't read in each of `places`, and, for one holding places, in those. */
export function unreads(device: Device, reader: Identity, places: readonly string[]): Record<string, Unread> {
  const me = beingOf(reader);
  const world = device.world;
  const proof = world.proveSession(reader.key);
  const read = positions(device, me);
  const handle = profileOf(device, reader, me, null).handle;
  const index = indexed(device);
  const readable = (id: string) => !device.refusedHere.has(id) && world.belongsIn(id) === true && world.canRead(id, proof);

  const own = (place: string): Unread => {
    const at = read[place] ?? null;
    const out: Unread = { unread: 0, more: false, mentions: 0, first: null, since: null, read: at, newest: null, places: [] };
    const chain = [place, ...index.chain(place)];
    for (const id of world.newestIn(place, COUNTED + 1)) {
      const s = world.state(id);
      if (!s?.ready || s.kind !== "message" || !readable(id)) continue;
      out.newest ??= { item: id, at: opAt(s) };
      if (at !== null && (id === at.item || opAt(s) < at.at)) break;
      if (s.owner === me) continue;
      if (out.unread === COUNTED) {
        out.more = true;
        break;
      }
      out.unread++;
      out.first = { item: id, at: opAt(s) };
      out.since = typeof s.props.published === "number" ? s.props.published : opAt(s);
      const text = s.props.text;
      if (typeof text === "string" && mentionCauses(device, me, handle, mentionWords(text), chain).length > 0) out.mentions++;
    }
    return out;
  };

  const result: Record<string, Unread> = {};
  for (const place of places) {
    if (!world.holds(place) || !world.canRead(place, proof)) continue;
    const u = own(place);
    for (const sub of world.newestIn(place, COUNTED)) {
      if (world.state(sub)?.kind.startsWith("place.") !== true || !readable(sub)) continue;
      const v = own(sub);
      if (v.unread === 0) continue;
      u.unread += v.unread;
      u.more ||= v.more;
      u.mentions += v.mentions;
      u.places.push(sub);
    }
    result[place] = u;
  }
  return result;
}

/** Every held place of `kinds` the reader may read that has something unread. */
export function unreadOfKinds(device: Device, reader: Identity, kinds: readonly string[]): Record<string, Unread> {
  const places = kinds.flatMap((k) => device.heldOfKind(k));
  return Object.fromEntries(Object.entries(unreads(device, reader, places)).filter(([, u]) => u.unread > 0));
}
