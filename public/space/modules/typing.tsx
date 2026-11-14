/**
 * Who is writing in the shown place right now, under its composer: signals of the place (signed,
 * momentary, served only to its readers; never history) saying `typing`, each counted for `lasts`
 * ms after it was made, until its maker says they stopped. `typingSender` is what a composer is
 * handed to say so as the viewer writes.
 */
import { createSignal, For, onCleanup, Show } from "solid-js";
import type { Json, Outcome } from "../../../src/actions.ts";
import type { Thing } from "../../things.ts";
import { opt, options, type Obj } from "../options.ts";
import { createRead, readyValue } from "../read.ts";

export const typingOptions = options({
  /** How long a typing signal counts after it was made (ms). */
  lasts: opt.int(10_000),
  /** How often, at most, the viewer's own writing is said again while it goes on (ms); under `lasts`. */
  every: opt.int(8000),
  /** The words for one, two and three people (`{a}`, `{b}`, `{c}` are their names), and for more. */
  one: opt.text("{a} is typing…"),
  two: opt.text("{a} and {b} are typing…"),
  three: opt.text("{a}, {b}, and {c} are typing…"),
  many: opt.text("Several people are typing…"),
});

export type TypingOptions = ReturnType<typeof typingOptions.decode>;
export const decodeTyping = (o: Obj): TypingOptions => typingOptions.decode(o);

/** A signal as it is read: who made it, when (ms), what it says. */
export interface Seen {
  by: string;
  at: number;
  payload: Readonly<Record<string, Json>>;
}

export interface TypingNeeds {
  /** Tells when signals may have changed, and ticks while nothing arrives. */
  signalChanges: (listener: () => void) => () => void;
  /** The live signals of each of `scopes` (comma-separated), by scope. */
  signals: (scopes: string) => Promise<Readonly<Record<string, readonly Seen[]>>>;
  shown: () => Thing | null;
  me: () => string;
  /** The name a person is shown by here. */
  nameOf: (id: string) => string;
}

/** Who of `signals` is typing at `now`: each maker's latest `typing` signal says so and is younger than `lasts`; oldest first. */
export function typingIn(signals: readonly Seen[], now: number, lasts: number, me: string): string[] {
  const latest = new Map<string, Seen>();
  for (const s of signals) {
    if (typeof s.payload.typing !== "boolean") continue;
    const had = latest.get(s.by);
    if (had === undefined || had.at <= s.at) latest.set(s.by, s);
  }
  return [...latest.values()].filter((s) => s.by !== me && s.payload.typing === true && now - s.at < lasts).sort((a, b) => a.at - b.at).map((s) => s.by);
}

/** The words for who is typing, as runs of words and names. */
export function typingParts(o: TypingOptions, names: readonly string[]): ({ text: string } | { name: string })[] {
  const pick = names.length === 1 ? o.one : names.length === 2 ? o.two : names.length === 3 ? o.three : o.many;
  return pick.split(/(\{[abc]\})/).filter((p) => p !== "").map((p) => (/^\{[abc]\}$/.test(p) ? { name: names["abc".indexOf(p.charAt(1))] ?? "" } : { text: p }));
}

export function typing(o: TypingOptions, n: TypingNeeds) {
  return { draw: () => <Typing o={o} n={n} /> };
}

function Typing(props: { o: TypingOptions; n: TypingNeeds }) {
  const { o, n } = props;
  const read = createRead(n.signalChanges, n.signals, () => {
    const place = n.shown()?.id;
    return place === undefined ? null : [place] as const;
  });
  const [now, setNow] = createSignal(Date.now());
  const tick = setInterval(() => setNow(Date.now()), 1000);
  onCleanup(() => {
    clearInterval(tick);
  });
  const who = () => {
    const place = n.shown()?.id;
    return place === undefined ? [] : typingIn(readyValue(read())?.[place] ?? [], now(), o.lasts, n.me());
  };
  return (
    <div class="typing" aria-live="polite" data-state={who().length > 0 ? "on" : undefined}>
      <Show when={who().length > 0}>
        <span class="typing-dots" aria-hidden="true"><span /><span /><span /></span>
        <span class="typing-text">
          <For each={typingParts(o, who().map(n.nameOf))}>{(p) => ("name" in p ? <b class="typing-name">{p.name}</b> : p.text)}</For>
        </span>
      </Show>
    </div>
  );
}

export interface TypingSenderNeeds {
  signal: (scope: string, payload: Record<string, Json>) => Promise<Outcome>;
}

/**
 * Says the viewer is typing in a place as they write there, again every `every` ms while they go on,
 * and that they stopped once what they wrote is empty (sent or cleared).
 */
export function typingSender(o: TypingOptions, n: TypingSenderNeeds): (place: string, text: string) => void {
  const said = new Map<string, number>();
  return (place, text) => {
    const at = said.get(place);
    if (text.trim() === "") {
      if (at === undefined) return;
      said.delete(place);
      void n.signal(place, { typing: false });
      return;
    }
    if (at !== undefined && Date.now() - at < o.every) return;
    said.set(place, Date.now());
    void n.signal(place, { typing: true });
  };
}
