/** One prop marked by many people: likes, emoji reactions, votes. */
import { useMenu } from "../../menu.ts";
import { mark } from "../../../src/inputs.ts";
import type { Action, Outcome } from "../../../src/actions.ts";
import { marked, mine, type Thing } from "../../things.ts";
import { get, type Obj } from "../options.ts";

export interface ReactionsOptions {
  prop: string;
  values: (string | number)[];
  show: "count" | "score";
  /** Whether values nobody chose yet are offered on a picker. */
  open: boolean;
  region: "head" | "body" | "foot" | "side";
}

export const decodeReactions = (o: Obj): ReactionsOptions => ({
  prop: get.str(o, "prop", "react"),
  values: get.values(o, "values", []),
  show: get.oneOf(o, "show", ["count", "score"] as const, "count"),
  open: get.bool(o, "open", false),
  region: get.oneOf(o, "region", ["head", "body", "foot", "side"] as const, "foot"),
});

export interface ReactionsNeeds {
  act: (action: Action) => Promise<Outcome>;
}

/** Where only one value is offered, marking an item with it, and toggling it. */
export function oneValue(o: ReactionsOptions, n: ReactionsNeeds): { set: (item: Thing) => void; toggle: (item: Thing) => void } | null {
  const v = o.values.length === 1 ? o.values[0] : undefined;
  if (v === undefined) return null;
  const clear = typeof v === "number" ? 0 : "";
  return {
    set: (item) => void n.act(mark(item.id, o.prop, v)),
    toggle: (item) => void n.act(mark(item.id, o.prop, mine(item, o.prop) === v ? clear : v)),
  };
}

export function reactions(o: ReactionsOptions, n: ReactionsNeeds) {
  return { item: [{ region: o.region, draw: (item: Thing) => <Reactions o={o} n={n} item={item} /> }] };
}

function Reactions(props: { o: ReactionsOptions; n: ReactionsNeeds; item: Thing }) {
  const { o, n, item } = props;
  const picker = useMenu<HTMLButtonElement, HTMLSpanElement>();
  const counts = marked(item, o.prop);
  const my = mine(item, o.prop);
  const clear = typeof o.values[0] === "number" ? 0 : "";
  const toggle = (v: string | number) => void n.act(mark(item.id, o.prop, my === v ? clear : v));
  if (o.show === "score") {
    return (
      <div class="reactions" data-show="score" role="group" aria-label="Votes">
        {o.values.map((v) => (
          <button key={v} type="button" class="reaction" data-value={v} aria-pressed={my === v} aria-label={Number(v) > 0 ? "Upvote" : "Downvote"} onClick={() => { toggle(v); }} />
        ))}
        <output class="reactions-score">{counts.sum}</output>
      </div>
    );
  }
  // With a fixed set offered as buttons, values nobody chose are shown only on the picker.
  const chosen = Object.entries(counts.byValue).filter(([, k]) => k > 0);
  const single = o.values.length === 1 ? o.values[0] : undefined;
  if (single !== undefined) {
    const k = counts.byValue[String(single)] ?? 0;
    return (
      <div class="reactions" data-show="count">
        <button type="button" class="reaction" data-value={single} data-prop={o.prop} aria-pressed={my === single} aria-label={o.prop} onClick={() => { toggle(single); }}>
          <span class="reaction-count">{k > 0 ? k : ""}</span>
        </button>
      </div>
    );
  }
  return (
    <div class="reactions" data-show="count">
      {chosen.map(([v, k]) => (
        <button key={v} type="button" class="reaction" data-value={v} aria-pressed={my === v} onClick={() => { toggle(v); }}>
          <span class="reaction-value">{v}</span> <span class="reaction-count">{k}</span>
        </button>
      ))}
      {o.open && (
        <span class="reaction-add">
          <button ref={picker.button} type="button" class="reaction-open" aria-haspopup="menu" aria-expanded={picker.open} aria-label="Add reaction" onClick={picker.toggle} />
          <span ref={picker.panel} class="reaction-picker" popover="manual" role="menu" tabIndex={-1}>
            {picker.open &&
              o.values.map((v) => (
                <button key={v} type="button" role="menuitem" onClick={() => { picker.set(false); toggle(v); }}>
                  {v}
                </button>
              ))}
          </span>
        </span>
      )}
    </div>
  );
}
