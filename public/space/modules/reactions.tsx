/** One prop marked by many people: likes, emoji reactions, votes. */
import type { JSX } from "preact";
import { useState } from "preact/hooks";
import { mark } from "../../../src/inputs.ts";
import type { Action, Outcome } from "../../../src/actions.ts";
import { marked, mine, type Thing } from "../../things.ts";
import { opt, options, type Obj } from "../options.ts";
import { ReactionPicker } from "../picker.tsx";
import { fromEvent, type From } from "../surface.tsx";

export interface ReactionsOptions {
  prop: string;
  values: (string | number)[];
  show: "count" | "score";
  /** Whether values nobody chose yet are offered on a picker. */
  open: boolean;
  /** How many of the values are offered on hover without opening the picker. */
  quick: number;
}

export const reactionsOptions = options({
  prop: opt.text("react"),
  values: opt.values([]),
  show: opt.choice(["count", "score"] as const, "count"),
  open: opt.bool(false),
  quick: opt.int(0),
});

export const decodeReactions = (o: Obj): ReactionsOptions => reactionsOptions.decode(o);

export interface ReactionsNeeds {
  act: (action: Action) => Promise<Outcome>;
  /** Shows who marked the item, and with what; null where nothing can. */
  who: ((item: Thing, prop: string, from: From | null) => void) | null;
  icon: (meaning: string, label?: string) => JSX.Element;
}

/** Where only one value is offered, marking an item with it, and toggling it. */
export function oneValue(o: ReactionsOptions, n: Pick<ReactionsNeeds, "act">): { set: (item: Thing) => void; toggle: (item: Thing) => void } | null {
  const v = o.values.length === 1 ? o.values[0] : undefined;
  if (v === undefined) return null;
  const clear = typeof v === "number" ? 0 : "";
  return {
    set: (item) => void n.act(mark(item.id, o.prop, v)),
    toggle: (item) => void n.act(mark(item.id, o.prop, mine(item, o.prop) === v ? clear : v)),
  };
}

/** Marking an item with any of the offered values, or taking one's mark back: for other modules that offer reacting. */
export function reacting(o: ReactionsOptions, n: Pick<ReactionsNeeds, "act">): { values: readonly (string | number)[]; toggle: (item: Thing, v: string | number) => void } {
  const clear = typeof o.values[0] === "number" ? 0 : "";
  return { values: o.values, toggle: (item, v) => void n.act(mark(item.id, o.prop, mine(item, o.prop) === v ? clear : v)) };
}

export function reactions(o: ReactionsOptions, n: ReactionsNeeds) {
  return { item: (item: Thing) => <Reactions o={o} n={n} item={item} /> };
}

function Reactions(props: { o: ReactionsOptions; n: ReactionsNeeds; item: Thing }) {
  const { o, n, item } = props;
  const [picking, setPicking] = useState(false);
  const counts = marked(item, o.prop);
  const my = mine(item, o.prop);
  const { toggle } = reacting(o, n);
  if (o.show === "score") {
    return (
      <div class="reactions" data-show="score" role="group" aria-label="Votes">
        {o.values.map((v) => (
          <button key={v} type="button" class="reaction" data-value={v} aria-pressed={my === v} onClick={() => { toggle(item, v); }}>
            {n.icon(Number(v) > 0 ? "upvote" : "downvote", Number(v) > 0 ? "Upvote" : "Downvote")}
          </button>
        ))}
        <output class="reactions-score" data-value={counts.sum}>{counts.sum}</output>
      </div>
    );
  }
  const single = o.values.length === 1 ? o.values[0] : undefined;
  if (single !== undefined) {
    const k = counts.byValue[String(single)] ?? 0;
    const pressed = my === single;
    return (
      <div class="reactions" data-show="count">
        <button type="button" class="reaction" data-value={single} data-prop={o.prop} aria-pressed={pressed} aria-label={o.prop} onClick={() => { toggle(item, single); }}>
          {n.icon(pressed ? "liked" : "like")}
          <span class="reaction-count" data-value={k}>{k > 0 ? k : ""}</span>
        </button>
      </div>
    );
  }
  // With a fixed set offered as buttons, values nobody chose are shown only on the picker.
  const chosen = Object.entries(counts.byValue).filter(([, k]) => k > 0);
  return (
    <div class="reactions" data-show="count">
      {chosen.map(([v, k]) => (
        <button
          key={v}
          type="button"
          class="reaction"
          data-value={v}
          aria-pressed={my === v}
          onClick={() => { toggle(item, o.values.find((x) => String(x) === v) ?? v); }}
          onContextMenu={(e) => {
            if (n.who === null) return;
            e.preventDefault();
            n.who(item, o.prop, fromEvent(e));
          }}
        >
          <span class="reaction-value">{v}</span> <span class="reaction-count" data-value={k}>{k}</span>
        </button>
      ))}
      {o.open && (
        <span class="reaction-add">
          <button type="button" class="reaction-open" aria-expanded={picking} aria-label="Add reaction" onClick={() => { setPicking(!picking); }}>
            {n.icon("emoji")}
          </button>
          {picking && <ReactionPicker values={o.values} mine={my} onPick={(v) => { setPicking(false); toggle(item, v); }} />}
        </span>
      )}
      {chosen.length > 0 && n.who !== null && (
        <button type="button" class="reaction-who" aria-label="See who reacted" onClick={(e) => { n.who?.(item, o.prop, fromEvent(e)); }}>
          {n.icon("more")}
        </button>
      )}
    </div>
  );
}
