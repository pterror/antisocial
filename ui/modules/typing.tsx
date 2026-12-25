/** Who is writing in the shown place right now, under its composer. */
import { For, Show } from "solid-js";
import type { Key } from "../../client/index.ts";
import { opt, options } from "../../public/space/options.ts";

export const typingOptions = options({
  /** The words for one, two and three people (`{a}`, `{b}`, `{c}` are their names), and for more. */
  one: opt.text("{a} is typing…"),
  two: opt.text("{a} and {b} are typing…"),
  three: opt.text("{a}, {b}, and {c} are typing…"),
  many: opt.text("Several people are typing…"),
});

export type TypingOptions = ReturnType<typeof typingOptions.decode>;

export interface TypingNeeds {
  /** Who is writing there now besides the viewer, whoever began first before the others. */
  writing: () => readonly Key[];
  /** The name a person is shown by here. */
  nameOf: (id: Key) => string;
}

/** The words for who is typing, as runs of words and names. */
export function typingParts(o: TypingOptions, names: readonly string[]): ({ text: string } | { name: string })[] {
  const pick = names.length === 1 ? o.one : names.length === 2 ? o.two : names.length === 3 ? o.three : o.many;
  return pick.split(/(\{[abc]\})/).filter((p) => p !== "").map((p) => (/^\{[abc]\}$/.test(p) ? { name: names["abc".indexOf(p.charAt(1))] ?? "" } : { text: p }));
}

export function typing(o: TypingOptions, n: TypingNeeds) {
  return {
    draw: () => (
      <div class="typing" aria-live="polite" data-state={n.writing().length > 0 ? "on" : undefined}>
        <Show when={n.writing().length > 0}>
          <span class="typing-dots" aria-hidden="true"><span /><span /><span /></span>
          <span class="typing-text">
            <For each={typingParts(o, n.writing().map(n.nameOf))}>{(p) => ("name" in p ? <b class="typing-name">{p.name}</b> : p.text)}</For>
          </span>
        </Show>
      </div>
    ),
  };
}
