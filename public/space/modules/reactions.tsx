/** One prop marked by many people: likes, emoji reactions, votes. */
import { createMemo, createSignal, For, Show, untrack, type JSX } from "solid-js";
import { Dynamic } from "solid-js/web";
import { createMenu } from "../../menu.ts";
import { mark } from "../../../src/inputs.ts";
import type { Action, Outcome } from "../../../src/actions.ts";
import { marked, mine, type Thing } from "../../things.ts";
import { opt, options, type Obj } from "../options.ts";
import { ReactionPicker, Value } from "../picker.tsx";
import type { CustomEmoji } from "../../emoji/emoji.ts";
import { fromEvent, type From } from "../surface.tsx";
import { attempt, Failed, useFailure } from "../../failure.tsx";

export interface ReactionsOptions {
  prop: string;
  values: (string | number)[];
  show: "count" | "score";
  /** Whether values nobody chose yet are offered on a picker. */
  open: boolean;
  /** How many of the values are offered on hover without opening the picker. */
  quick: number;
  /** Whether any emoji may be chosen, the space's own included, beyond `values`. */
  any: boolean;
}

export const reactionsOptions = options({
  prop: opt.text("react"),
  values: opt.values([]),
  show: opt.choice(["count", "score"] as const, "count"),
  open: opt.bool(false),
  quick: opt.int(0),
  any: opt.bool(false),
});

export const decodeReactions = (o: Obj): ReactionsOptions => reactionsOptions.decode(o);

export interface ReactionsNeeds {
  act: (action: Action) => Promise<Outcome>;
  /** Shows who marked the item, and with what; null where nothing can. */
  who: ((item: Thing, prop: string, from: From | null) => void) | null;
  icon: (meaning: string, label?: string) => JSX.Element;
  /** The space's own emoji, offered and drawn where `any` is. */
  custom: () => readonly CustomEmoji[];
}

/** Where an item's marking failed, so its reactions say it whichever control marked it (a button, the like key, a tool). */
const markedAt = (item: Thing, prop: string) => `reactions:${item.id}:${prop}`;

/** Where only one value is offered, marking an item with it, and toggling it. */
export function oneValue(o: ReactionsOptions, n: Pick<ReactionsNeeds, "act">): { set: (item: Thing) => void; toggle: (item: Thing) => void } | null {
  const v = o.values.length === 1 ? o.values[0] : undefined;
  if (v === undefined) return null;
  const clear = typeof v === "number" ? 0 : "";
  return {
    set: (item) => void attempt(markedAt(item, o.prop), n.act(mark(item.id, o.prop, v))),
    toggle: (item) => void attempt(markedAt(item, o.prop), n.act(mark(item.id, o.prop, mine(item, o.prop) === v ? clear : v))),
  };
}

/** Marking an item with any of the offered values, or taking one's mark back: for other modules that offer reacting. */
export function reacting(o: ReactionsOptions, n: Pick<ReactionsNeeds, "act">): { values: readonly (string | number)[]; any: boolean; toggle: (item: Thing, v: string | number) => void } {
  const clear = typeof o.values[0] === "number" ? 0 : "";
  return { values: o.values, any: o.any, toggle: (item, v) => void attempt(markedAt(item, o.prop), n.act(mark(item.id, o.prop, mine(item, o.prop) === v ? clear : v))) };
}

export function reactions(o: ReactionsOptions, n: ReactionsNeeds) {
  return { item: (item: Thing) => <Reactions o={o} n={n} item={item} /> };
}

function Reactions(props: { o: ReactionsOptions; n: ReactionsNeeds; item: Thing }) {
  const { o, n, item } = props;
  const marking = useFailure(markedAt(item, o.prop));
  const counts = () => marked(item, o.prop);
  const my = () => mine(item, o.prop);
  const [celebrating, setCelebrating] = createSignal<string | number | null>(null);
  const reacted = reacting(o, n);
  const toggle = (it: Thing, v: string | number) => {
    if (my() !== v) setCelebrating(v);
    reacted.toggle(it, v);
  };
  /** A press that celebrates is marked until its animation ends. */
  const celebrated = (v: string | number) => (celebrating() === v ? "" : undefined);
  const ended = (v: string | number) => (e: AnimationEvent) => {
    if (celebrating() === v && CELEBRATIONS.has(e.animationName)) setCelebrating(null);
  };
  if (o.show === "score") {
    return (
      <div class="reactions" data-show="score" role="group" aria-label="Votes">
        <For each={o.values}>
          {(v) => (
            <button type="button" class="reaction" data-value={v} aria-pressed={my() === v} data-celebrate={celebrated(v)} onAnimationEnd={ended(v)} onClick={() => { toggle(item, v); }}>
              {Number(v) > 0 ? n.icon("upvote", "Upvote") : n.icon("downvote", "Downvote")}
            </button>
          )}
        </For>
        <Count class="reactions-score" as="output" value={counts().sum} />
        <Failed reason={marking.failed()} />
      </div>
    );
  }
  const single = o.values.length === 1 ? o.values[0] : undefined;
  if (single !== undefined) {
    const pressed = () => my() === single;
    return (
      <div class="reactions" data-show="count">
        <button type="button" class="reaction" data-value={single} data-prop={o.prop} aria-pressed={pressed()} aria-label={o.prop} data-celebrate={celebrated(single)} onAnimationEnd={ended(single)} onClick={() => { toggle(item, single); }}>
          {pressed() ? n.icon("liked") : n.icon("like")}
          <Count class="reaction-count" value={counts().byValue[String(single)] ?? 0} hideZero />
        </button>
        <Failed reason={marking.failed()} />
      </div>
    );
  }
  const picker = createMenu<HTMLButtonElement, HTMLDivElement>();
  // With a fixed set offered as buttons, values nobody chose are shown only on the picker; with none chosen, nothing is drawn (reacting starts from the item's tools).
  const chosen = createMemo(
    () => Object.entries(counts().byValue).filter(([, k]) => k > 0).map(([v]) => v),
    [],
    { equals: (a, b) => a.length === b.length && a.every((v, i) => v === b[i]) },
  );
  return (
    <Show
      when={chosen().length > 0}
      fallback={
        <Show when={marking.failed() !== null}>
          <div class="reactions" data-show="count">
            <Failed reason={marking.failed()} />
          </div>
        </Show>
      }
    >
      <div class="reactions" data-show="count">
        <For each={chosen()}>
          {(v) => (
            <button
              type="button"
              class="reaction"
              data-value={v}
              aria-pressed={my() === v}
              data-celebrate={celebrated(v)}
              onAnimationEnd={ended(v)}
              onClick={() => { toggle(item, o.values.find((x) => String(x) === v) ?? v); }}
              onContextMenu={(e) => {
                const who = n.who;
                if (who === null) return;
                e.preventDefault();
                who(item, o.prop, fromEvent(e));
              }}
            >
              <span class="reaction-value"><Value v={v} custom={n.custom()} /></span> <Count class="reaction-count" value={counts().byValue[v] ?? 0} />
            </button>
          )}
        </For>
        <Show when={o.open}>
          <span class="reaction-add">
            <button ref={picker.button} type="button" class="reaction-open" aria-haspopup="dialog" aria-expanded={picker.open()} aria-label="Add reaction" onClick={() => { picker.toggle(); }}>
              {n.icon("emoji")}
            </button>
            <ReactionPicker panel={picker.panel} open={picker.open()} values={o.values} any={o.any} custom={n.custom()} mine={my()} onPick={(v) => { picker.set(false); toggle(item, v); }} />
          </span>
        </Show>
        <Show when={n.who}>
          {(who) => (
            <button type="button" class="reaction-who" aria-label="See who reacted" onClick={(e) => { who()(item, o.prop, fromEvent(e)); }}>
              {n.icon("more")}
            </button>
          )}
        </Show>
        <Failed reason={marking.failed()} />
      </div>
    </Show>
  );
}

/** The animations a press celebrates with (space.css); when one ends, the celebration is over. */
const CELEBRATIONS = new Set(["motion-like", "motion-vote", "motion-vote-down"]);

/** A count that rolls up or down to a new value; the first value it's drawn with just shows. Each value is a new element, so its roll starts again. */
function Count(props: { class: string; value: number; hideZero?: boolean; as?: "span" | "output" }) {
  let last = untrack(() => props.value);
  const dir = createMemo<"up" | "down" | undefined>((was) => {
    const v = props.value;
    if (v === last) return was;
    const next = v > last ? "up" : "down";
    last = v;
    return next;
  }, undefined);
  return (
    <For each={[props.value]}>
      {(v) => (
        <Dynamic component={props.as ?? "span"} class={props.class} data-changed={dir()} data-value={v}>
          {props.hideZero === true && v === 0 ? "" : v}
        </Dynamic>
      )}
    </For>
  );
}
