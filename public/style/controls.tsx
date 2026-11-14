/**
 * The look editor's controls, each markup in Preact with its behaviour from a headless module in
 * `controls/`: a slider, a scrubbable number, a choice among options (a segmented control or a
 * gallery). Each is controlled: it shows `value` and hands changes to `onChange`, and `onEnd`
 * after each gesture, so a drag is one undo step.
 */
import type { ComponentChildren } from "preact";
import { useLayoutEffect, useMemo, useRef } from "preact/hooks";
import { choice } from "./controls/choice.ts";
import { scrubber } from "./controls/scrubber.ts";
import { slider } from "./controls/slider.ts";

export interface Watched<T> {
  get: () => T;
  set: (v: T) => void;
  watch: (listener: () => void) => () => void;
}

/**
 * A prop as a Watched for a headless module: `get` is the latest value rendered, `set` hands a
 * change to the latest `onChange`, and listeners hear each new value after it is rendered.
 */
export function useWatched<T>(value: T, onChange: (v: T) => void): Watched<T> {
  const latest = useRef({ value, onChange, listeners: new Set<() => void>() });
  latest.current.onChange = onChange;
  const changed = latest.current.value !== value;
  latest.current.value = value;
  useLayoutEffect(() => {
    if (changed) for (const l of latest.current.listeners) l();
  });
  return useMemo(
    () => ({
      get: () => latest.current.value,
      set: (v: T) => {
        latest.current.onChange(v);
      },
      watch: (l: () => void) => {
        latest.current.listeners.add(l);
        return () => latest.current.listeners.delete(l);
      },
    }),
    [],
  );
}

let made = 0;
export const useId = (prefix: string) => useMemo(() => `${prefix}-${String(++made)}`, []);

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
  children?: ComponentChildren;
  name?: string;
}

export function Slider(p: SliderProps) {
  const track = useRef<HTMLDivElement>(null);
  const thumb = useRef<HTMLSpanElement>(null);
  const value = useWatched(p.value, p.onChange);
  const end = useRef(p.onEnd);
  end.current = p.onEnd;
  const id = useId("slider");
  useLayoutEffect(() => {
    if (!track.current || !thumb.current) return;
    return slider({ track: track.current, thumb: thumb.current, value, min: p.min, max: p.max, step: p.step, ...(p.text ? { text: p.text } : {}), end: () => end.current?.() });
  }, [p.min, p.max, p.step]);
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
  glyph?: ComponentChildren;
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
  const handle = useRef<HTMLSpanElement>(null);
  const field = useRef<HTMLInputElement>(null);
  const value = useWatched(p.value, p.onChange);
  const from = useRef(p.placeholder);
  from.current = p.placeholder;
  const end = useRef(p.onEnd);
  end.current = p.onEnd;
  useLayoutEffect(() => {
    if (!handle.current || !field.current) return;
    return scrubber({
      handle: handle.current,
      field: field.current,
      value,
      from: () => from.current,
      step: p.step,
      ...(p.min !== undefined ? { min: p.min } : {}),
      ...(p.max !== undefined ? { max: p.max } : {}),
      format: (n) => `${trimmed(n)}${p.unit}`,
      parse: (t) => {
        const n = parseFloat(t);
        return Number.isFinite(n) ? n : null;
      },
      end: () => end.current?.(),
    });
  }, [p.step, p.unit, p.min, p.max]);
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
  preview?: ComponentChildren;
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
  const group = useRef<HTMLDivElement>(null);
  const value = useWatched<K | null>(p.value, (k) => {
    if (k !== null) p.onChange(k);
  });
  const options = useRef(p.options);
  options.current = p.options;
  useLayoutEffect(() => {
    const el = group.current;
    if (!el) return;
    return choice<K>({
      element: el,
      items: () => {
        const buttons = [...el.querySelectorAll<HTMLElement>(":scope > [data-option]")];
        return options.current.flatMap((o, i) => {
          const b = buttons[i];
          return b === undefined ? [] : [{ key: o.key, element: b }];
        });
      },
      value: { get: value.get, set: value.set, watch: value.watch },
      ...(p.columns !== undefined ? { columns: p.columns } : {}),
    });
  }, [p.columns, p.options.map((o) => String(o.key)).join("\n")]);
  return (
    <div class="look-choice" data-look={p.look ?? "segmented"} data-name={p.name} aria-label={p.label} ref={group} style={p.columns !== undefined ? { "--columns": String(p.columns) } : undefined}>
      {p.options.map((o) => (
        <button key={String(o.key)} type="button" data-option="" aria-label={o.preview === undefined ? undefined : o.label} title={o.label}>
          {o.preview ?? o.label}
        </button>
      ))}
    </div>
  );
}
