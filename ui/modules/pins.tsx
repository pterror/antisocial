/**
 * A place's pinned items. Placed inside items, it marks a pinned one; placed in the layout, it's the
 * button opening the list of them, newest pinned first, each with a way to it. `pinning` is the pin
 * and unpin entry another part's menu offers.
 */
import { For, Show, type JSX } from "solid-js";
import type { Key, Row } from "../../client/index.ts";
import { Avatar, Time } from "../../public/common.tsx";
import { Failed, useFailure, type Answered } from "../../public/failure.tsx";
import { createMenu } from "../../public/menu.ts";
import { opt, options } from "../../public/space/options.ts";
import { Markdown } from "../../public/text/reader.tsx";
import { kindOf, when, words } from "../item.ts";
import type { Shown } from "../people.ts";

export const pinsOptions = options({
  label: opt.text("Pin Message"),
  unpin: opt.text("Unpin Message"),
  /** Beside a pinned item; empty for none. */
  mark: opt.text("pinned"),
  title: opt.text("Pinned Messages"),
  empty: opt.text("This channel doesn't have any pinned messages... yet."),
  jump: opt.text("Jump"),
});

export type PinsOptions = ReturnType<typeof pinsOptions.decode>;

/** A pinned item, as `pins` has it: newest pinned first. */
export interface Pin {
  thing: Key;
  item?: Row["item"];
}

export interface PinsNeeds {
  /** What the place shown pins. */
  pins: () => readonly Pin[];
  pin: (item: Key, on: boolean) => Promise<Answered>;
  /** Whether the viewer may pin and unpin here. */
  mayPin: () => boolean;
  who: (id: Key) => Shown;
  /** Takes the viewer to an item where it's drawn. */
  jump: (item: Key) => void;
  icon: (meaning: string, label?: string) => JSX.Element;
}

/** The pin or unpin entry for an item's menu, or null where the viewer may do neither. */
export function pinning(o: PinsOptions, n: Pick<PinsNeeds, "pins" | "pin" | "mayPin">) {
  return (row: Row): { label: string; run: () => Promise<Answered> } | null => {
    if (kindOf(row.item) !== "message" || !n.mayPin()) return null;
    const on = n.pins().some((p) => p.thing === row.thing);
    return { label: on ? o.unpin : o.label, run: () => n.pin(row.thing, !on) };
  };
}

export function pins(o: PinsOptions, n: PinsNeeds) {
  return {
    item: (row: Row, depth: number) => (
      <Show when={depth === 0 && o.mark !== "" && n.pins().some((p) => p.thing === row.thing)}>
        <span class="pin">
          {n.icon("pin")} {o.mark}
        </span>
      </Show>
    ),
    draw: () => <List o={o} n={n} />,
  };
}

function List(props: { o: PinsOptions; n: PinsNeeds }) {
  const { o, n } = props;
  const menu = createMenu<HTMLButtonElement, HTMLDivElement>();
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
            <For each={n.pins().filter((p) => p.item !== undefined)} fallback={<li class="pins-empty">{o.empty}</li>}>
              {(p) => {
                const by = () => n.who(p.item?.author ?? "");
                return (
                  <li class="pins-entry">
                    <article class="pins-card">
                      <Avatar id={by().id} name={by().name} size={40} src={by().picture} />
                      <div class="pins-card-body">
                        <header class="pins-card-head">
                          <span class="pins-card-name">{by().name}</span>
                          <Time at={when(p.item)} as="day" />
                        </header>
                        <Markdown class="text" text={words(p.item)} />
                      </div>
                    </article>
                    <span class="pins-actions">
                      <button type="button" class="pins-jump" onClick={() => { menu.set(false); n.jump(p.thing); }}>
                        {o.jump}
                      </button>
                      <Show when={n.mayPin()}>
                        <button type="button" class="pins-unpin" aria-label={o.unpin} onClick={() => void unpinning.attempt(n.pin(p.thing, false))}>
                          {n.icon("close")}
                        </button>
                      </Show>
                    </span>
                  </li>
                );
              }}
            </For>
          </ol>
          <Failed reason={unpinning.failed()} />
        </Show>
      </div>
    </span>
  );
}
