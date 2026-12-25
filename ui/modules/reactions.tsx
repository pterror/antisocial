/** What many people said about an item with one press: likes, emoji, votes. */
import { createMemo, createSignal, For, Show, untrack, type JSX } from "solid-js";
import { Dynamic } from "solid-js/web";
import type { Row } from "../../client/index.ts";
import type { CustomEmoji } from "../../public/emoji/emoji.ts";
import { attempt, Failed, useFailure, type Answered } from "../../public/failure.tsx";
import { createMenu } from "../../public/menu.ts";
import { opt, options } from "../../public/space/options.ts";
import { ReactionPicker, Value } from "../../public/space/picker.tsx";
import { fromEvent, type From } from "../../public/space/surface.tsx";
import { count, mine, total } from "../item.ts";

export const reactionsOptions = options({
  /** What a press says: that they like it, an emoji of their choosing, or a vote up or down. */
  say: opt.choice(["emoji", "like", "vote"] as const, "emoji"),
  /** The emoji offered first; the votes offered, of `1` and `-1`, with none said meaning both. */
  values: opt.texts([]),
  /** Whether emoji nobody chose yet are offered on a picker. */
  open: opt.bool(false),
  /** How many of the emoji are offered on hover without opening the picker. */
  quick: opt.int(0),
  /** Whether any emoji may be chosen, the space's own included, beyond `values`. */
  any: opt.bool(false),
});

export type ReactionsOptions = ReturnType<typeof reactionsOptions.decode>;

export interface ReactionsNeeds {
  /** Does the act that says it, or takes it back. */
  act: (act: "like" | "emoji" | "vote", args: Record<string, string | number | boolean>) => Promise<Answered>;
  /** Shows who said what about the item; null where nothing can. */
  who: ((row: Row, from: From | null) => void) | null;
  icon: (meaning: string, label?: string) => JSX.Element;
  /** The space's own emoji, offered and drawn where `any` is. */
  custom: () => readonly CustomEmoji[];
}

/** Where an item's marking failed, so its reactions say it whichever control marked it (a button, the like key, a tool). */
const markedAt = (row: Row) => `reactions:${row.thing}`;

const has = (row: Row, o: ReactionsOptions, v: string): boolean =>
  o.say === "like" ? mine(row.item, "liked").length > 0 : o.say === "vote" ? mine(row.item, "vote").some((m) => JSON.stringify(m.value) === v) : mine(row.item, "reaction").some((m) => m.emoji === v);

/** Saying it about an item, or taking it back: for the reactions themselves and for others that offer reacting. */
export function reacting(o: ReactionsOptions, n: Pick<ReactionsNeeds, "act">): { values: readonly string[]; any: boolean; has: (row: Row, v: string) => boolean; toggle: (row: Row, v: string) => void } {
  return {
    values: o.values,
    any: o.any,
    has: (row, v) => has(row, o, v),
    toggle: (row, v) => {
      const yes = !has(row, o, v);
      const thing = row.thing;
      void attempt(markedAt(row), o.say === "like" ? n.act("like", { thing, yes }) : o.say === "vote" ? n.act("vote", { thing, value: yes ? Number(v) : 0 }) : n.act("emoji", { thing, emoji: v, yes }));
    },
  };
}

export function reactions(o: ReactionsOptions, n: ReactionsNeeds) {
  return { item: (row: Row) => <Reactions o={o} n={n} row={row} /> };
}

/** The one thing a like says, and what counts of emoji are named after. */
const LIKE = "1";
const REACTION = "reaction ";

function Reactions(props: { o: ReactionsOptions; n: ReactionsNeeds; row: Row }) {
  const { o, n } = props;
  const marking = useFailure(untrack(() => markedAt(props.row)));
  const [celebrating, setCelebrating] = createSignal<string | null>(null);
  const reacted = reacting(o, n);
  const pressed = (v: string) => reacted.has(props.row, v);
  const toggle = (v: string) => {
    if (!pressed(v)) setCelebrating(v);
    reacted.toggle(props.row, v);
  };
  /** A press that celebrates is marked until its animation ends. */
  const celebrated = (v: string) => (celebrating() === v ? "" : undefined);
  const ended = (v: string) => (e: AnimationEvent) => {
    if (celebrating() === v && CELEBRATIONS.has(e.animationName)) setCelebrating(null);
  };
  if (o.say === "vote") {
    return (
      <div class="reactions" data-show="score" role="group" aria-label="Votes">
        <For each={["1", "-1"].filter((v) => o.values.length === 0 || o.values.includes(v))}>
          {(v) => (
            <button type="button" class="reaction" data-value={v} aria-pressed={pressed(v)} data-celebrate={celebrated(v)} onAnimationEnd={ended(v)} onClick={() => { toggle(v); }}>
              {v === "1" ? n.icon("upvote", "Upvote") : n.icon("downvote", "Downvote")}
            </button>
          )}
        </For>
        <Count class="reactions-score" as="output" value={total(props.row.item, "vote")} />
        <Failed reason={marking.failed()} />
      </div>
    );
  }
  if (o.say === "like") {
    const liked = () => pressed(LIKE);
    return (
      <div class="reactions" data-show="count">
        <button type="button" class="reaction" data-value={LIKE} data-prop="like" aria-pressed={liked()} data-celebrate={celebrated(LIKE)} onAnimationEnd={ended(LIKE)} onClick={() => { toggle(LIKE); }}>
          {liked() ? n.icon("liked", "like") : n.icon("like", "like")}
          <Count class="reaction-count" value={count(props.row.item, "liked")} hideZero />
        </button>
        <Failed reason={marking.failed()} />
      </div>
    );
  }
  const picker = createMenu<HTMLButtonElement, HTMLDivElement>();
  // With a fixed set offered as buttons, values nobody chose are shown only on the picker; with none chosen, nothing is drawn (reacting starts from the item's tools).
  const chosen = createMemo<string[]>(
    (was) => {
      const now = Object.keys(props.row.item?.counts ?? {}).filter((k) => k.startsWith(REACTION)).map((k) => k.slice(REACTION.length));
      // Those there already keep their places, whatever order the counts come in.
      return [...was.filter((v) => now.includes(v)), ...now.filter((v) => !was.includes(v))];
    },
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
              aria-pressed={pressed(v)}
              data-celebrate={celebrated(v)}
              onAnimationEnd={ended(v)}
              onClick={() => { toggle(v); }}
              onContextMenu={(e) => {
                const who = n.who;
                if (who === null) return;
                e.preventDefault();
                who(props.row, fromEvent(e));
              }}
            >
              <span class="reaction-value"><Value v={v} custom={n.custom()} /></span> <Count class="reaction-count" value={count(props.row.item, `${REACTION}${v}`)} />
            </button>
          )}
        </For>
        <Show when={o.open}>
          <span class="reaction-add">
            <button ref={picker.button} type="button" class="reaction-open" aria-haspopup="dialog" aria-expanded={picker.open()} aria-label="Add reaction" onClick={() => { picker.toggle(); }}>
              {n.icon("emoji")}
            </button>
            <ReactionPicker panel={picker.panel} open={picker.open()} values={o.values} any={o.any} custom={n.custom()} mine={null} onPick={(v) => { picker.set(false); toggle(String(v)); }} />
          </span>
        </Show>
        <Show when={n.who}>
          {(who) => (
            <button type="button" class="reaction-who" aria-label="See who reacted" onClick={(e) => { who()(props.row, fromEvent(e)); }}>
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
