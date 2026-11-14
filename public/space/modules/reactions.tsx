/** One prop marked by many people: likes, emoji reactions, votes. */
import { useRef, useState } from "preact/hooks";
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

/** The animations a press celebrates with (space.css); when one ends, the celebration is over. */
const CELEBRATIONS = new Set(["motion-like", "motion-vote", "motion-vote-down"]);

function Reactions(props: { o: ReactionsOptions; n: ReactionsNeeds; item: Thing }) {
  const { o, n, item } = props;
  const [picking, setPicking] = useState(false);
  const counts = marked(item, o.prop);
  const my = mine(item, o.prop);
  const clear = typeof o.values[0] === "number" ? 0 : "";
  const [celebrating, setCelebrating] = useState<string | number | null>(null);
  const toggle = (v: string | number) => {
    if (my !== v) setCelebrating(v);
    void n.act(mark(item.id, o.prop, my === v ? clear : v));
  };
  const celebrate = (v: string | number) => (celebrating === v ? { "data-celebrate": "", onAnimationEnd: (e: AnimationEvent) => { if (CELEBRATIONS.has(e.animationName)) setCelebrating(null); } } : {});
  if (o.show === "score") {
    return (
      <div class="reactions" data-show="score" role="group" aria-label="Votes">
        {o.values.map((v) => (
          <button key={v} type="button" class="reaction" data-value={v} aria-pressed={my === v} aria-label={Number(v) > 0 ? "Upvote" : "Downvote"} {...celebrate(v)} onClick={() => { toggle(v); }} />
        ))}
        <Count class="reactions-score" as="output" value={counts.sum} />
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
        <button type="button" class="reaction" data-value={single} data-prop={o.prop} aria-pressed={my === single} aria-label={o.prop} {...celebrate(single)} onClick={() => { toggle(single); }}>
          <Count class="reaction-count" value={k} hideZero />
        </button>
      </div>
    );
  }
  return (
    <div class="reactions" data-show="count">
      {chosen.map(([v, k]) => (
        <button key={v} type="button" class="reaction" data-value={v} aria-pressed={my === v} {...celebrate(v)} onClick={() => { toggle(v); }}>
          <span class="reaction-value">{v}</span> <Count class="reaction-count" value={k} />
        </button>
      ))}
      {o.open && (
        <span class="reaction-add">
          <button type="button" class="reaction-open" aria-expanded={picking} aria-label="Add reaction" onClick={() => { setPicking(!picking); }} />
          <span class="reaction-picker" role="menu" data-surface="menu" data-state={picking ? "open" : "closed"} inert={!picking}>
            {o.values.map((v) => (
              <button key={v} type="button" role="menuitem" onClick={() => { setPicking(false); toggle(v); }}>
                {v}
              </button>
            ))}
          </span>
        </span>
      )}
    </div>
  );
}

/** A count that rolls up or down to a new value; the first value it's drawn with just shows. */
function Count(props: { class: string; value: number; hideZero?: boolean; as?: "span" | "output" }) {
  const last = useRef(props.value);
  const dir = useRef<"up" | "down" | undefined>(undefined);
  if (props.value !== last.current) {
    dir.current = props.value > last.current ? "up" : "down";
    last.current = props.value;
  }
  const Tag = props.as ?? "span";
  return (
    <Tag key={props.value} class={props.class} data-changed={dir.current}>
      {props.hideZero === true && props.value === 0 ? "" : props.value}
    </Tag>
  );
}
