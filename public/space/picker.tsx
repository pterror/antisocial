/** Choosing one of a set of reaction values, searchable by the names given for them. A helper for the modules that offer reacting. */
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

export function ReactionPicker(props: { values: readonly (string | number)[]; mine: string | number | null; onPick: (v: string | number) => void }) {
  const [q, setQ] = useState("");
  const shown = props.values.filter((v) => q.trim() === "" || String(v).includes(q) || (NAMES[String(v)] ?? "").includes(q.trim().toLowerCase()));
  return (
    <div class="reaction-picker" role="dialog" aria-label="Pick a reaction" data-surface="popout" data-state="open">
      <input class="reaction-picker-search" type="search" placeholder="Find the perfect reaction" aria-label="Find a reaction" value={q} onInput={(e) => { setQ(e.currentTarget.value); }} autofocus />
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
    </div>
  );
}
