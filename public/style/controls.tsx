/**
 * The look editor's controls, each markup in Solid with its behaviour from a headless module in
 * `controls/`: a slider, a scrubbable number, a choice among options (a segmented control or a
 * gallery). Each is controlled: it shows `value` and hands changes to `onChange`, and `onEnd`
 * after each gesture, so a drag is one undo step.
 */
import { createEffect, createMemo, Index, on, onCleanup, type JSX } from "solid-js";
import { toWatched } from "@pterror/interact-solid";
import { choice } from "./controls/choice.ts";
import { scrubber } from "./controls/scrubber.ts";
import { slider } from "./controls/slider.ts";

export interface Watched<T> {
  get: () => T;
  set: (v: T) => void;
  watch: (listener: () => void) => () => void;
}

/** A value read from props as a Watched for a headless module: `set` hands a change to the latest `onChange`, and listeners hear each new value. */
export function watched<T>(value: () => T, onChange: (v: T) => void): Watched<T> {
  const w = toWatched(value);
  return { get: w.get, watch: w.watch, set: onChange };
}

let made = 0;
export const makeId = (prefix: string) => `${prefix}-${String(++made)}`;

export interface SliderProps {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  text?: (n: number) => string;
  onChange: (n: number) => void;
  onEnd?: () => void;
  /** Drawn inside the track, under the thumb (a gradient, a preview). */
  children?: JSX.Element;
  name?: string;
}

export function Slider(p: SliderProps) {
  let track!: HTMLDivElement;
  let thumb!: HTMLSpanElement;
  const value = watched(
    () => p.value,
    (n) => {
      p.onChange(n);
    },
  );
  const id = makeId("slider");
  createEffect(
    on([() => p.min, () => p.max, () => p.step], ([min, max, step]) => {
      onCleanup(slider({ track, thumb, value, min, max, step, ...(p.text ? { text: p.text } : {}), end: () => p.onEnd?.() }));
    }),
  );
  return (
    <div class="look-slider" data-name={p.name}>
      <span class="look-slider-label" id={id}>
        {p.label}
      </span>
      <div class="look-slider-track" ref={track}>
        {p.children}
        <span class="look-slider-thumb" ref={thumb} aria-labelledby={id} />
      </div>
      <output class="look-slider-value">{p.text ? p.text(p.value) : String(p.value)}</output>
    </div>
  );
}

export interface ScrubProps {
  label: string;
  /** Shown in the handle instead of the label (an icon, a side's name). */
  glyph?: JSX.Element;
  value: number | null;
  /** What the page has now, shown while nothing is set. */
  placeholder: number;
  unit: string;
  step: number;
  min?: number;
  max?: number;
  onChange: (n: number | null) => void;
  onEnd?: () => void;
  name?: string;
  state?: "set" | "inherited";
}

const trimmed = (n: number) => String(Number(n.toFixed(3)));

export function Scrub(p: ScrubProps) {
  let handle!: HTMLSpanElement;
  let field!: HTMLInputElement;
  const value = watched(
    () => p.value,
    (n) => {
      p.onChange(n);
    },
  );
  createEffect(
    on([() => p.step, () => p.unit, () => p.min, () => p.max], ([step, unit, min, max]) => {
      onCleanup(
        scrubber({
          handle,
          field,
          value,
          from: () => p.placeholder,
          step,
          ...(min !== undefined ? { min } : {}),
          ...(max !== undefined ? { max } : {}),
          format: (n) => `${trimmed(n)}${unit}`,
          parse: (t) => {
            const n = parseFloat(t);
            return Number.isFinite(n) ? n : null;
          },
          end: () => p.onEnd?.(),
        }),
      );
    }),
  );
  return (
    <label class="look-scrub" data-name={p.name} data-state={p.state ?? (p.value === null ? "inherited" : "set")}>
      <span class="look-scrub-handle" ref={handle} title={`Drag to change ${p.label}`}>
        {p.glyph ?? p.label}
      </span>
      <input class="look-scrub-field" ref={field} aria-label={p.label} placeholder={`${trimmed(p.placeholder)}${p.unit}`} spellcheck={false} autocomplete="off" />
    </label>
  );
}

export interface Option<K> {
  key: K;
  label: string;
  /** Drawn in the option instead of its label, which is then its accessible name. */
  preview?: JSX.Element;
}

export interface ChoiceProps<K> {
  label: string;
  options: readonly Option<K>[];
  value: K | null;
  onChange: (k: K) => void;
  columns?: number;
  /** `segmented` (a row of short options) or `gallery` (previews). */
  look?: "segmented" | "gallery";
  name?: string;
}

export function Choice<K>(p: ChoiceProps<K>) {
  let group!: HTMLDivElement;
  // Read once per change of what they depend on, so each option's preview is made once.
  const options = createMemo(() => p.options);
  const value = watched<K | null>(
    () => p.value,
    (k) => {
      if (k !== null) p.onChange(k);
    },
  );
  const keys = () => options().map((o) => String(o.key)).join("\n");
  createEffect(
    on([keys, () => p.columns], ([, columns]) => {
      onCleanup(
        choice<K>({
          element: group,
          items: () => {
            const buttons = [...group.querySelectorAll<HTMLElement>(":scope > [data-option]")];
            return options().flatMap((o, i) => {
              const b = buttons[i];
              return b === undefined ? [] : [{ key: o.key, element: b }];
            });
          },
          value,
          ...(columns !== undefined ? { columns } : {}),
        }),
      );
    }),
  );
  return (
    <div class="look-choice" data-look={p.look ?? "segmented"} data-name={p.name} aria-label={p.label} ref={group} style={p.columns !== undefined ? { "--columns": String(p.columns) } : undefined}>
      <Index each={options()}>
        {(o) => (
          <button type="button" data-option="" aria-label={o().preview === undefined ? undefined : o().label} title={o().label}>
            {o().preview ?? o().label}
          </button>
        )}
      </Index>
    </div>
  );
}
