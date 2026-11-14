/**
 * Threads as their readers make them out, from a thread's view: a place (kind `place.thread`) born
 * in the message it was started from, or in its channel when started from nothing, relating to that
 * channel by `parent` (and to its starter by `starter`). Nothing about a thread runs by itself:
 * whether it's archived is read from when it was last written in, how long it was made to stay open
 * and whether someone archived it by hand; whether someone has joined it, from their latest member
 * mark in it, else from whether they started it or wrote in it.
 */
import type { Action } from "../../src/actions.ts";
import { labelsJson, type Label } from "../../src/kinds.ts";
import { mark, say, thread } from "../../src/inputs.ts";
import { messages, when, type Thing } from "../things.ts";
import { activity } from "./order.ts";

export const THREAD = "place.thread";

/** The relation from a thread to its channel, and from one started from a message to that message. */
export const PARENT = "parent";
export const STARTER = "starter";

/** The prop of a member mark: `joined`, or `left`. */
export const MEMBER = "member";

export const isThread = (t: Thing): boolean => t.kind === THREAD;

/** The thread an item is drawn for: the item itself when it's a thread, else the first thread started from it. */
export function threadOf(item: Thing): Thing | null {
  if (isThread(item)) return item;
  return (item.contains ?? []).find((c) => c.held && isThread(c)) ?? null;
}

export const nameOf = (t: Thing): string => (t.typed?.kind === "place" ? t.typed.name : "");

/** Its messages, oldest first. */
export const said = (t: Thing): Thing[] => [...messages(t)].sort((a, b) => when(a) - when(b));

/** When anything last happened in it: its newest message, as the message says it was written, else when it was made. */
export const lastActive = activity;

/**
 * Whether it reads as archived at `now` (ms): archived by hand and not written in since, or quiet
 * for longer than it was made to stay open. Unarchiving by hand counts as activity, as Discord's
 * does; a message after an archive unarchives it.
 */
export function isArchived(t: Thing, now: number): boolean {
  if (t.typed?.kind !== "place") return false;
  const last = lastActive(t);
  const byHand = t.edited?.archived?.at ?? t.at ?? 0;
  const archived = t.props?.archived;
  if (archived === true && last <= byHand) return true;
  const since = archived === false ? Math.max(last, byHand) : last;
  const after = t.props?.archiveAfter;
  return typeof after === "number" && after > 0 && now - since > after * 60_000;
}

/** Whether `me` is one of its members: as their latest member mark says, else whether they started it or wrote in it. */
export function joined(t: Thing, me: string): boolean {
  const m = t.mine?.[MEMBER];
  if (m === "joined") return true;
  if (m === "left") return false;
  return t.owner?.id === me || messages(t).some((x) => x.owner?.id === me);
}

/** Its members, by id: those whose latest mark joined, and those who started it or wrote in it and haven't left. */
export function membersOf(t: Thing, marks: readonly { id: string; value: string }[]): string[] {
  const latest = new Map(marks.map((m) => [m.id, m.value]));
  const implied = [t.owner?.id, ...messages(t).map((x) => x.owner?.id)].filter((x): x is string => x !== undefined);
  return [...new Set([...marks.filter((m) => m.value === "joined").map((m) => m.id), ...implied])].filter((id) => latest.get(id) !== "left");
}

/** What starting a thread takes. */
export interface Start {
  /** The channel it's in. */
  channel: string;
  /** The message it's started from, if any. */
  starter: string | null;
  name: string;
  /** The first message in it, if any. */
  message: string;
  /** Minutes without a new message after which it reads as archived. */
  archiveAfter: number;
  /** Labels it carries, by prop (a forum post's tags), as the place offers them. */
  labels: Readonly<Record<string, readonly Label[]>>;
  /** The place whose writers may write in it. */
  openTo: string;
}

/** The thread's own make (`thread` in src/inputs.ts), and the first message's make once the thread's id is known. */
export function startActions(s: Start): { thread: Action; first: (thread: string) => Action | null } {
  const labels = Object.fromEntries(Object.entries(s.labels).filter(([, v]) => v.length > 0).map(([k, v]) => [k, labelsJson(v)]));
  return {
    thread: thread(s.channel, s.starter, s.name, s.openTo, { archiveAfter: s.archiveAfter, ...labels }),
    first: (made) => (s.message.trim() === "" ? null : say(made, s.message.trim(), { openTo: s.openTo })),
  };
}

export const archiveAction = (thread: string, archived: boolean): Action => ({ do: "set", scope: thread, prop: "archived", value: archived });

export const joinAction = (thread: string, join: boolean): Action => mark(thread, MEMBER, join ? "joined" : "left");
