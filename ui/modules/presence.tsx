/**
 * Saying that the viewer is here while a space with this module is drawn: the status they chose, or
 * idle after `idleAfter` ms without input. Invisible is said as offline.
 */
import { createEffect, createSignal, onCleanup } from "solid-js";
import type { Json } from "../../client/index.ts";
import { opt, options } from "../../public/space/options.ts";
import type { Status } from "../parts/around.ts";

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

export interface PresenceNeeds {
  chosen: () => string;
  say: (status: Status) => void;
  /** Hears input from the viewer until the returned function is called. */
  activity: (listener: () => void) => () => void;
}

/** What the viewer is said to be, from what they chose and whether they've done anything lately. */
export const sayOf = (chosen: string, idle: boolean): Status => (chosen === "invisible" ? "offline" : chosen === "idle" || chosen === "dnd" ? chosen : idle ? "idle" : "online");

export function presence(o: PresenceOptions, n: PresenceNeeds) {
  const [idle, setIdle] = createSignal(false);
  let timer: ReturnType<typeof setTimeout> | undefined;
  const wait = () => {
    clearTimeout(timer);
    timer = setTimeout(() => { setIdle(true); }, o.idleAfter);
  };
  wait();
  createEffect(() => { n.say(sayOf(n.chosen(), idle())); });
  const stop = n.activity(() => {
    setIdle(false);
    wait();
  });
  onCleanup(() => {
    clearTimeout(timer);
    stop();
  });
  return {};
}
