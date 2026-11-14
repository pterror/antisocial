/**
 * Pinned items: the shown place relates to each item it pins by `pins`, so whoever may write the
 * place may pin and unpin (the core judges the relation; pinning without write on the whole place
 * needs rights per prop). Placed inside items it marks a pinned item and draws the line a pin leaves
 * in the conversation; placed in the layout, the button opening the place's pinned items, newest
 * pinned first, each with a way to it. `pinning` is the pin and unpin entry another part's menu
 * offers.
 *
 * The line in the conversation is an item the pinner makes beside the pin (kind `notice`, verb
 * `pinned`, relating to what was pinned by `subject`), as any program pinning would: it is the
 * pinner's, born in the place, read by its readers.
 */
import { createEffect, For, Show, untrack, type JSX } from "solid-js";
import type { Action, Outcome } from "../../../src/actions.ts";
import { make } from "../../../src/inputs.ts";
import { textOf, when, type Thing } from "../../things.ts";
import { Avatar, owner, Time } from "../../common.tsx";
import { Markdown } from "../../text/reader.tsx";
import { Failed, useFailure } from "../../failure.tsx";
import { opt, options, type Obj } from "../options.ts";
import { createRead, readyValue } from "../read.ts";
import { createMenu } from "../../menu.ts";

export const pinsOptions = options({
  label: opt.text("Pin Message"),
  unpin: opt.text("Unpin Message"),
  /** Beside a pinned item; empty for none. */
  mark: opt.text("pinned"),
  title: opt.text("Pinned Messages"),
  empty: opt.text("This channel doesn't have any pinned messages... yet."),
  jump: opt.text("Jump"),
  /** The line a pin leaves in the conversation; `{by}` the pinner, `{item}` and `{all}` the links below. Empty: a pin leaves none. */
  notice: opt.text("{by} pinned {item} to this channel. See all {all}."),
  item: opt.text("a message"),
  all: opt.text("pinned messages"),
});

export type PinsOptions = ReturnType<typeof pinsOptions.decode>;
export const decodePins = (o: Obj): PinsOptions => pinsOptions.decode(o);

export interface PinsNeeds {
  changes: (listener: () => void) => () => void;
  things: (ids: readonly string[], depth: number) => Promise<Thing[]>;
  /** The place shown, with its relations. */
  shown: () => Thing | null;
  act: (action: Action) => Promise<Outcome>;
  /** Whether the pinned list is open, opening and closing it. */
  isOpen: () => boolean;
  open: () => void;
  close: () => void;
  /** Takes the viewer to an item where it's drawn. */
  jump: (item: string) => void;
  icon: (meaning: string, label?: string) => JSX.Element;
}

/** The items `place` pins, newest pinned first. */
export const pinnedIn = (place: Thing | null): string[] => (place?.relations ?? []).filter((r) => r.rel === "pins").map((r) => r.to.id).reverse();

/** What a pin's line says: its verb, and what it's about. */
const noticeOf = (item: Thing): string | null => (item.typed?.kind === "notice" && item.typed.verb === "pinned" ? ((item.relations ?? []).find((r) => r.rel === "subject")?.to.id ?? "") : null);

/** Pinning `item` in `place` and leaving the line in the conversation, or unpinning it; the first refusal stops the rest. */
export async function pin(o: PinsOptions, n: Pick<PinsNeeds, "act">, place: string, item: string, on: boolean): Promise<Outcome> {
  if (!on) return n.act({ do: "unrelate", scope: place, rel: "pins", to: item });
  const pinned = await n.act({ do: "relate", scope: place, rel: "pins", to: item });
  if (!pinned.ok || o.notice === "") return pinned;
  return n.act(make("notice", { in: place, props: { verb: "pinned", text: "" }, readers: [`read@${place}`], relations: [{ rel: "subject", to: item }] }));
}

/** The pin or unpin entry for `item`'s menu, where it lies in the shown place. */
export function pinning(o: PinsOptions, n: Pick<PinsNeeds, "act" | "shown">) {
  return (item: Thing): { label: string; run: () => Promise<Outcome> } | null => {
    const place = n.shown();
    if (place === null || item.kind !== "message") return null;
    const on = pinnedIn(place).includes(item.id);
    return { label: on ? o.unpin : o.label, run: () => pin(o, n, place.id, item.id, !on) };
  };
}

export function pins(o: PinsOptions, n: PinsNeeds) {
  return {
    item: (item: Thing, depth: number) => (depth > 0 ? null : <Pinned o={o} n={n} item={item} />),
    draw: () => <List o={o} n={n} />,
  };
}

function Pinned(props: { o: PinsOptions; n: PinsNeeds; item: Thing }) {
  const { o, n } = props;
  const subject = () => noticeOf(props.item);
  const pinned = () => pinnedIn(n.shown()).includes(props.item.id);
  return (
    <Show when={subject()} fallback={<Show when={pinned() && o.mark !== ""}><span class="pin">{n.icon("pin")} {o.mark}</span></Show>}>
      {(about) => <Notice o={o} n={n} item={props.item} about={about()} />}
    </Show>
  );
}

function Notice(props: { o: PinsOptions; n: PinsNeeds; item: Thing; about: string }) {
  const { o, n } = props;
  const parts = () => o.notice.split(/(\{by\}|\{item\}|\{all\})/).filter((p) => p !== "");
  return (
    <p class="pin-notice">
      <span class="pin-notice-icon">{n.icon("pin")}</span>
      <span class="pin-notice-words">
        <For each={parts()}>
          {(p) =>
            p === "{by}" ? (
              <strong class="pin-notice-by">{owner(props.item).name}</strong>
            ) : p === "{item}" ? (
              <button type="button" class="pin-notice-link" disabled={props.about === ""} onClick={() => { n.jump(props.about); }}>
                {o.item}
              </button>
            ) : p === "{all}" ? (
              <button type="button" class="pin-notice-link" onClick={() => { n.open(); }}>
                {o.all}
              </button>
            ) : (
              p
            )
          }
        </For>
      </span>
      <span class="pin-notice-time">
        <Time at={props.item.at ?? 0} as="day" />
      </span>
    </p>
  );
}

function List(props: { o: PinsOptions; n: PinsNeeds }) {
  const { o, n } = props;
  const menu = createMenu<HTMLButtonElement, HTMLDivElement>();
  // Opened from here, or from a pin's line in the conversation through `isOpen`; closed by either.
  createEffect(() => {
    if (n.isOpen()) menu.set(true);
  });
  createEffect(() => {
    if (!menu.open() && untrack(n.isOpen)) n.close();
  });
  // Ids travel joined, as `things` sends them, so the read is asked again only when the list changes.
  const pinned = createRead(n.changes, (ids: string, depth: number) => n.things(ids === "" ? [] : ids.split(","), depth), () => (menu.open() ? [pinnedIn(n.shown()).join(","), 1] : null));
  const unpinning = useFailure();
  return (
    <span class="pins-open-slot">
      <button ref={menu.button} type="button" class="pins-open" aria-haspopup="dialog" aria-expanded={menu.open()} onClick={() => { menu.toggle(); }}>
        {n.icon("pin", o.title)}
      </button>
      <div ref={menu.panel} class="pins-popout" popover="manual" role="dialog" aria-label={o.title}>
        <Show when={menu.open()}>
          <header class="pins-head">
            {n.icon("pin")}
            <h2>{o.title}</h2>
          </header>
          <ol class="pins-list">
            <For each={(readyValue(pinned()) ?? []).filter((t) => t.held)} fallback={<li class="pins-empty">{o.empty}</li>}>
              {(t) => (
                <li class="pins-entry">
                  <article class="pins-card">
                    <Avatar id={owner(t).id} name={owner(t).name} size={40} />
                    <div class="pins-card-body">
                      <header class="pins-card-head">
                        <span class="pins-card-name">{owner(t).name}</span>
                        <Time at={when(t)} as="day" />
                      </header>
                      <Markdown class="text" text={textOf(t)} />
                    </div>
                  </article>
                  <span class="pins-actions">
                    <button type="button" class="pins-jump" onClick={() => { menu.set(false); n.jump(t.id); }}>
                      {o.jump}
                    </button>
                    <button type="button" class="pins-unpin" aria-label={o.unpin} onClick={() => { const place = n.shown(); if (place !== null) void unpinning.attempt(pin(o, n, place.id, t.id, false)); }}>
                      {n.icon("close")}
                    </button>
                  </span>
                </li>
              )}
            </For>
          </ol>
          <Failed reason={unpinning.failed()} />
        </Show>
      </div>
    </span>
  );
}
