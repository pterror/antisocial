/**
 * Shorthand for the inputs to `make`. These build values only; every platform shape is still the
 * generic action with these inputs, and none of these knows any platform.
 */
import type { Action, Json, Relation } from "./actions.ts";

type Make = Extract<Action, { do: "make" }>;

export interface MakeOptions {
  in?: string | null;
  name?: string;
  props?: Record<string, Json>;
  relations?: Relation[];
  readers?: string[];
  writers?: string[];
  admins?: string[];
  until?: number | null;
  containerReads?: boolean;
}

export function make(kind: string, o: MakeOptions = {}): Make {
  const props = { ...(o.props ?? {}) };
  if (o.name !== undefined) props.name = o.name;
  return {
    do: "make",
    kind,
    in: o.in ?? null,
    props,
    relations: o.relations ?? [],
    readers: o.readers ?? [],
    writers: o.writers ?? [],
    admins: o.admins ?? [],
    until: o.until ?? null,
    ...(o.containerReads === false ? { containerReads: false } : {}),
  };
}

/**
 * Something said in a container, readable by whoever reads the container. `openTo` names a place
 * whose writers may put things in it too (replies, reactions, votes), which with the core's roles
 * also lets them edit it. Name the place itself, not the item replied to: the core resolves a role
 * held through another scope only as far as an op pins, which is one hop from where it acts.
 */
export function say(into: string, text: string, o: MakeOptions & { openTo?: string } = {}): Make {
  return make("message", {
    ...o,
    in: into,
    props: { text, ...(o.props ?? {}) },
    readers: [`read@${into}`, ...(o.readers ?? [])],
    writers: o.openTo !== undefined ? [`write@${o.openTo}`, ...(o.writers ?? [])] : (o.writers ?? []),
  });
}

/** An item carrying one value of `prop` in `target`: a reaction, a vote, an answer to a poll. */
export function mark(target: string, prop: string, value: Json): Make {
  return make("mark", { in: target, props: { [prop]: value }, readers: [`read@${target}`] });
}

/**
 * A profile `presenter` shows itself by, born in `into`: its own being for everywhere, or a space for
 * that space alone (`for`). It names its presenter; the presenter's own `presents` relation to it is
 * the other half (`presentProfile`).
 */
export function profile(presenter: string, into: string, fields: Record<string, Json>, forSpace: string | null = null): Make {
  return make("profile", { in: into, props: forSpace === null ? fields : { ...fields, for: forSpace }, relations: [{ rel: "presenter", to: presenter }], readers: [`read@${into}`] });
}

/** A being's half of presenting a profile. */
export function presentProfile(being: string, profileId: string): Action {
  return { do: "relate", scope: being, rel: "presents", to: profileId };
}

/**
 * A thread: a place of its own born in the message it's started from, or in its channel when it's
 * started from nothing, relating to the channel by `parent` and to its starter by `starter`. Its
 * readers are the channel's; `openTo` names the place whose writers write in it.
 */
export function thread(channel: string, starter: string | null, name: string, openTo: string, props: Record<string, Json> = {}): Make {
  return make("place.thread", {
    in: starter ?? channel,
    name,
    props,
    relations: [{ rel: "parent", to: channel }, ...(starter === null ? [] : [{ rel: "starter", to: starter }])],
    readers: [`read@${channel}`],
    writers: [`write@${openTo}`],
  });
}
