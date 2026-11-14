/**
 * Choosing one of a set of reaction values, searchable by the names given for them. A helper for the
 * modules that offer reacting. It is a menu as the shell's are (`public/menu.ts`): opened by its
 * button, it stays open until a value is chosen, Escape, or a press outside.
 */
import type { RefObject } from "preact";
import { useState } from "preact/hooks";

/** Words to find each emoji by; an emoji with none is found only by itself. */
const NAMES: Readonly<Record<string, string>> = {
  "👍": "thumbs up yes agree",
  "❤️": "heart love",
  "😂": "laugh joy tears",
  "🐸": "frog",
  "🎉": "party tada celebrate",
  "😮": "wow surprised open mouth",
  "😢": "sad cry tear",
  "🙏": "please thanks pray",
  "🔥": "fire hot lit",
  "👀": "eyes look",
  "💯": "hundred perfect",
  "✨": "sparkles shiny",
};

/** The picker's panel, always drawn (hidden until open) so the menu can place it; its content only while open. */
export function ReactionPicker(props: { panel: RefObject<HTMLDivElement>; open: boolean; values: readonly (string | number)[]; mine: string | number | null; onPick: (v: string | number) => void }) {
  return (
    <div ref={props.panel} class="reaction-picker" popover="manual" role="dialog" aria-label="Pick a reaction" tabIndex={-1}>
      {props.open && <Choices values={props.values} mine={props.mine} onPick={props.onPick} />}
    </div>
  );
}

function Choices(props: { values: readonly (string | number)[]; mine: string | number | null; onPick: (v: string | number) => void }) {
  const [q, setQ] = useState("");
  const shown = props.values.filter((v) => q.trim() === "" || String(v).includes(q) || (NAMES[String(v)] ?? "").includes(q.trim().toLowerCase()));
  return (
    <>
      <input class="reaction-picker-search" type="search" placeholder="Find the perfect reaction" aria-label="Find a reaction" value={q} onInput={(e) => { setQ(e.currentTarget.value); }} />
      <ul class="reaction-picker-grid" role="listbox" aria-label="Reactions">
        {shown.map((v) => (
          <li key={v}>
            <button type="button" role="option" aria-selected={props.mine === v} title={NAMES[String(v)]?.split(" ")[0] ?? String(v)} onClick={() => { props.onPick(v); }}>
              {v}
            </button>
          </li>
        ))}
      </ul>
      {shown.length === 0 && <p class="reaction-picker-none">No reaction matches.</p>}
    </>
  );
}
