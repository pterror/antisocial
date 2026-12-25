/** The labels a place offers what's in it: which there are, which are chosen, and how they're drawn and picked. */
import { createSignal, For, onCleanup, Show, type JSX } from "solid-js";
import type { Client, Key, Row } from "../../client/index.ts";
import { roving } from "../../public/roving.ts";
import { shared } from "../compose.tsx";
import { facts } from "../item.ts";
import { createView, type Live } from "../live.ts";

/** As `labels` has it, in the place's order. */
export interface Label {
  label: Key;
  name: string | null;
  emoji: string | null;
  background: string | null;
  color: string | null;
  /** How many of the place's one thing may have; null for any number. */
  most: number | null;
}

export const createLabels = (client: Client, place: () => Key | null): Live<Label> =>
  createView<Label>(client, () => { const p = place(); return p === null ? null : { view: "labels", args: { place: p } }; });

/** The labels of what's shown. */
export const labelsShown = shared((app) => createLabels(app.client, () => app.shown?.thing ?? null));

/** The labels an item has. */
export const labelsOn = (row: Row): Key[] => facts(row.item, "labeled").flatMap((x) => (typeof x.label === "string" ? [x.label] : []));

/** The labels what's listed is narrowed to: things with any of them. They're those of what's shown, so showing something else drops them. */
export const narrowed = shared((app) => {
  const [now, set] = createSignal<{ in: Key | null; labels: readonly Key[] }>({ in: null, labels: [] });
  const at = () => app.shown?.thing ?? null;
  return { get: () => (now().in === at() ? now().labels : []), set: (labels: readonly Key[]) => { set({ in: at(), labels }); } };
});

const colors = (l: Label): JSX.CSSProperties | undefined => (l.background === null ? undefined : { "--flair-bg": l.background, "--flair-ink": l.color ?? "inherit" });

/** A label as a pill: its emoji, then its name, in its colors where it has any. */
export function Pill(props: { label: Label }) {
  return (
    <span class="label-pill" data-label={props.label.name ?? ""} data-coloured={props.label.background === null ? undefined : ""} style={colors(props.label)}>
      <Show when={props.label.emoji}>
        {(e) => <span class="label-emoji" aria-hidden="true">{e()}</span>}
      </Show>
      {props.label.name}
    </span>
  );
}

/** Picking up to `max` of the labels offered; at most one is a radio choice, more are toggles. */
export function Chooser(props: { offered: readonly Label[]; value: readonly Key[]; max: number; label: string; onChange: (v: Key[]) => void }) {
  const one = () => props.max <= 1;
  const has = (l: Label) => props.value.includes(l.label);
  const toggle = (l: Label) => {
    if (one()) props.onChange([l.label]);
    else if (has(l)) props.onChange(props.value.filter((v) => v !== l.label));
    else if (props.value.length < props.max) props.onChange([...props.value, l.label]);
  };
  return (
    <div class="label-chooser" role={one() ? "radiogroup" : "group"} aria-label={props.label} ref={(el) => { if (one()) onCleanup(roving(el, { items: '[role="radio"]', orientation: "both", select: true })); }}>
      <For each={props.offered}>
        {(l) => (
          <button type="button" class="label-choice" role={one() ? "radio" : undefined} aria-checked={one() ? has(l) : undefined} aria-pressed={one() ? undefined : has(l)} disabled={!one() && !has(l) && props.value.length >= props.max} onClick={() => { toggle(l); }}>
            <Pill label={l} />
          </button>
        )}
      </For>
    </div>
  );
}
