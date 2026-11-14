/**
 * Who is here: while a space with this module is drawn, the viewer says so with a signal of their
 * own being (signed, momentary, served only to readers of the being, gone after 30 s), again every
 * `every` ms, saying the status they chose (their `presence` setting, kept in their prefs) or idle
 * after `idleAfter` ms without input. Invisible says offline once and then nothing. `statusOf` reads
 * a being's status from its signals for whatever shows it (a member list, a card, the user panel).
 *
 * A signal is of one scope, so a status is said once, on the being, whatever spaces it is shown in;
 * a reader learns it from each being it subscribed to.
 */
import { createEffect, on, onCleanup } from "solid-js";
import type { Json, Outcome } from "../../../src/actions.ts";
import { opt, options, type Obj } from "../options.ts";

/** What a status can be as others see it. */
export type Status = "online" | "idle" | "dnd" | "offline";

/** What a viewer can choose: a status others see, or `invisible`, shown to others as offline. */
export interface Choice {
  status: string;
  label: string;
  note: string;
}

const choicesOf = (v: Json | undefined): Choice[] =>
  Array.isArray(v)
    ? v.flatMap((c) => (typeof c === "object" && c !== null && !Array.isArray(c) && typeof c.status === "string" && typeof c.label === "string" ? [{ status: c.status, label: c.label, note: typeof c.note === "string" ? c.note : "" }] : []))
    : [];

export const presenceOptions = options({
  /** How often the viewer's status is said again while drawn (ms); under the 30 s a signal lives. */
  every: opt.int(20_000),
  /** After how long without input an online viewer is said to be idle (ms). */
  idleAfter: opt.int(10 * 60_000),
  choices: opt.json(
    [
      { status: "online", label: "Online" },
      { status: "idle", label: "Idle" },
      { status: "dnd", label: "Do Not Disturb", note: "You will not receive any desktop notifications." },
      { status: "invisible", label: "Invisible", note: "You will not appear online, but will have full access." },
    ],
    choicesOf,
  ),
});

export type PresenceOptions = ReturnType<typeof presenceOptions.decode>;
export const decodePresence = (o: Obj): PresenceOptions => presenceOptions.decode(o);

const STATUSES: readonly string[] = ["online", "idle", "dnd", "offline"];

/** A signal as it is read. */
export interface Seen {
  by: string;
  at: number;
  payload: Readonly<Record<string, Json>>;
}

/** A being's status from the live signals of its own scope: its latest that says one, else offline. */
export function statusOf(signals: readonly Seen[], being: string): Status {
  let latest: Seen | undefined;
  for (const s of signals) if (s.by === being && typeof s.payload.presence === "string" && (latest === undefined || latest.at <= s.at)) latest = s;
  const said = latest?.payload.presence;
  return typeof said === "string" && STATUSES.includes(said) ? (said as Status) : "offline";
}

export interface PresenceNeeds {
  me: () => string;
  /** The status the viewer chose, if they did. */
  chosen: () => Json | undefined;
  signal: (scope: string, payload: Record<string, Json>) => Promise<Outcome>;
  /** Hears input from the viewer until the returned function is called. */
  activity: (listener: () => void) => () => void;
}

/** What the viewer is said to be at `now`, from what they chose and when they last did anything. */
export function sayOf(o: PresenceOptions, chosen: Json | undefined, lastInput: number, now: number): Status {
  const c = typeof chosen === "string" ? chosen : "online";
  if (c === "invisible") return "offline";
  if (c === "online" && now - lastInput >= o.idleAfter) return "idle";
  return STATUSES.includes(c) ? (c as Status) : "online";
}

export function presence(o: PresenceOptions, n: PresenceNeeds) {
  let lastInput = Date.now();
  let said: Status | null = null;
  const say = () => {
    const status = sayOf(o, n.chosen(), lastInput, Date.now());
    // Offline is said once; after that, saying nothing lets the last signal end.
    if (status === "offline" && said === "offline") return;
    said = status;
    void n.signal(n.me(), { presence: status });
  };
  createEffect(on(() => [n.me(), n.chosen()], say));
  const beat = setInterval(say, Math.max(1000, Math.min(o.every, 25_000)));
  const stop = n.activity(() => {
    const wasIdle = sayOf(o, n.chosen(), lastInput, Date.now()) === "idle";
    lastInput = Date.now();
    if (wasIdle) say();
  });
  onCleanup(() => {
    clearInterval(beat);
    stop();
  });
  return {};
}
