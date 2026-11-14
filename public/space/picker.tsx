/**
 * Choosing a reaction: the values a space offers first, then, where it offers any emoji, its own
 * emoji and every Unicode emoji by group, all searchable by name and shortcode. A helper for the
 * modules that offer reacting. It is a menu as the shell's are (`public/menu.ts`): opened by its
 * button, it stays open until a value is chosen, Escape, or a press outside.
 */
import { createSignal, For, onCleanup, Show } from "solid-js";
import { roving } from "../roving.ts";
import { EMOJI, findEmoji, GROUPS, written, type CustomEmoji } from "../emoji/emoji.ts";

export interface PickerProps {
  panel: (el: HTMLDivElement) => void;
  open: boolean;
  /** The values offered first (a space's quick reactions), or the only ones. */
  values: readonly (string | number)[];
  /** Whether any emoji may be chosen, beyond `values`. */
  any: boolean;
  /** The space's own emoji, chosen as `:name:`. */
  custom: readonly CustomEmoji[];
  mine: string | number | null;
  onPick: (v: string | number) => void;
}

const nameOf = new Map(EMOJI.map((e) => [e[0], `${e[1]} ${e[3]}`]));

/** The picker's panel, always drawn (hidden until open) so the menu can place it; its content only while open. `panel` is the menu's ref for it. */
export function ReactionPicker(props: PickerProps) {
  return (
    <div ref={props.panel} class="reaction-picker" popover="manual" role="dialog" aria-label="Pick a reaction" tabIndex={-1}>
      <Show when={props.open}>
        <Choices {...props} />
      </Show>
    </div>
  );
}

/** A value as drawn: a space's own emoji as its picture, anything else as itself. */
export function Value(props: { v: string | number; custom: readonly CustomEmoji[] }) {
  const own = () => (typeof props.v === "string" ? props.custom.find((e) => written(e.name) === props.v) : undefined);
  return (
    <Show when={own()} fallback={<>{props.v}</>}>
      {(e) => <img class="custom-emoji-image" src={e().src} alt={String(props.v)} />}
    </Show>
  );
}

function Choices(props: PickerProps) {
  const [q, setQ] = createSignal("");
  const words = () => q().trim().toLowerCase();
  const offered = () => props.values.filter((v) => words() === "" || String(v).includes(words()) || (nameOf.get(String(v)) ?? "").includes(words()));
  const found = () => (props.any ? findEmoji(words(), props.custom) : { custom: [], unicode: [] });
  const button = (v: string | number, title: string) => (
    <li role="none">
      <button type="button" role="option" aria-selected={props.mine === v} title={title} onClick={() => { props.onPick(v); }}>
        <Value v={v} custom={props.custom} />
      </button>
    </li>
  );
  const none = () => offered().length === 0 && found().custom.length === 0 && found().unicode.length === 0;
  return (
    <>
      <input ref={(el) => { requestAnimationFrame(() => { el.focus(); }); }} class="reaction-picker-search" type="search" placeholder="Find the perfect reaction" aria-label="Find a reaction" value={q()} onInput={(e) => { setQ(e.currentTarget.value); }} />
      <div class="reaction-picker-sections" role="listbox" aria-label="Reactions" hidden={none()} ref={(el) => { onCleanup(roving(el, { items: '[role="option"]', orientation: "both" })); }}>
        <Show when={offered().length > 0}>
          <div class="reaction-picker-section" data-group="offered">
            <h3 class="reaction-picker-group" aria-hidden="true">{props.any ? "Frequently used" : "Reactions"}</h3>
            <ul class="reaction-picker-grid" role="group" aria-label={props.any ? "Frequently used" : "Reactions"}>
              <For each={offered()}>{(v) => button(v, nameOf.get(String(v))?.split(" ")[0] ?? String(v))}</For>
            </ul>
          </div>
        </Show>
        <Show when={found().custom.length > 0}>
          <div class="reaction-picker-section" data-group="custom">
            <h3 class="reaction-picker-group" aria-hidden="true">This space</h3>
            <ul class="reaction-picker-grid" role="group" aria-label="This space's emoji">
              <For each={found().custom}>{(e) => button(written(e.name), written(e.name))}</For>
            </ul>
          </div>
        </Show>
        <For each={GROUPS}>
          {(g) => {
            const inGroup = () => found().unicode.filter((e) => e[2] === g[0]);
            return (
              <Show when={inGroup().length > 0}>
                <div class="reaction-picker-section" data-group={g[1]}>
                  <h3 class="reaction-picker-group" aria-hidden="true">{g[2]}</h3>
                  <ul class="reaction-picker-grid" role="group" aria-label={g[2]}>
                    <For each={inGroup()}>{(e) => button(e[0], e[1])}</For>
                  </ul>
                </div>
              </Show>
            );
          }}
        </For>
      </div>
      <Show when={none()}>
        <p class="reaction-picker-none">No reaction matches.</p>
      </Show>
    </>
  );
}
