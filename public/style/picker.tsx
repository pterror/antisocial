/**
 * The colour picker, composed from the headless area and sliders: an OKLCH or HSV area with a hue
 * strip and an alpha strip, entry as hex, rgb or oklch, an eyedropper, swatches from the tokens and
 * recent colours, where the colour is in gamut, and its contrast (WCAG 2 and APCA) against what it
 * is seen with. Every part works from the keyboard. `ColourField` is a swatch button that opens it
 * in a popover (interact's `popover`, `inView`, `dismiss` and `focusWhen`).
 */
import { cell, dismiss, focusWhen, inView, popover } from "@pterror/interact-list";
import { createEffect, createMemo, createSignal, For, on, onCleanup, onMount, Show, untrack } from "solid-js";
import { area } from "./controls/area.ts";
import { makeId, watched, Choice } from "./controls.tsx";
import { slider } from "./controls/slider.ts";
import {
  apcaLc,
  apcaUse,
  formatColour,
  gamutOf,
  hsvToRgb,
  inSrgb,
  oklchToRgb,
  parseColour,
  rgbToHsv,
  rgbToOklch,
  sameColour,
  toSrgbGamut,
  wcagLevel,
  wcagRatio,
  type Format,
  type Oklch,
} from "./colour.ts";

export interface Swatch {
  label: string;
  /** What choosing it writes (a token's `var()`, or a colour). */
  css: string;
  colour: Oklch;
}

/** What the colour is seen with, for contrast: it is text over `colour`, or the background under text of `colour`. */
export interface Against {
  colour: Oklch;
  role: "text" | "background";
}

export interface PickerProps {
  label: string;
  value: Oklch;
  /** The CSS a change writes. A drag's changes are followed by one `onEnd`. */
  onChange: (css: string) => void;
  onEnd: () => void;
  swatches: readonly Swatch[];
  against: Against | null;
  /** Picks a colour from the page when the browser has no EyeDropper. */
  pickFromPage: () => Promise<Oklch | null>;
  /** Heard when picking from the page starts and ends, so a press on the page then doesn't close the picker. */
  onPicking?: (on: boolean) => void;
}

type Mode = "oklch" | "hsv";
const C_MAX = 0.37;
const RECENT_KEY = "look-recent-colours";

function readRecent(): string[] {
  try {
    const v: unknown = JSON.parse(localStorage.getItem(RECENT_KEY) ?? "[]");
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string").slice(0, 12) : [];
  } catch {
    return [];
  }
}
function keepRecent(css: string) {
  try {
    localStorage.setItem(RECENT_KEY, JSON.stringify([css, ...readRecent().filter((c) => c !== css)].slice(0, 12)));
  } catch {
    // Recent colours are a convenience; without storage there are none.
  }
}

interface EyeDropperLike {
  open: () => Promise<{ sRGBHex: string }>;
}
const eyeDropper = (): (new () => EyeDropperLike) | undefined => (window as unknown as { EyeDropper?: new () => EyeDropperLike }).EyeDropper;

const css = (c: Oklch) => {
  const { r, g, b } = oklchToRgb(toSrgbGamut(c));
  const ch = (n: number) => String(Math.round(Math.min(1, Math.max(0, n)) * 255));
  return `rgb(${ch(r)} ${ch(g)} ${ch(b)} / ${String(c.alpha)})`;
};

/** Draws the area for one hue: every pixel's colour, out-of-sRGB pixels left clear with the gamut edge marked, and the WCAG AA edge against `against` if there is one. */
function drawArea(canvas: HTMLCanvasElement, mode: Mode, hue: number, against: Against | null) {
  const w = canvas.width;
  const h = canvas.height;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  const img = ctx.createImageData(w, h);
  const pass: boolean[] = new Array<boolean>(w * h).fill(false);
  const inside: boolean[] = new Array<boolean>(w * h).fill(false);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const fx = x / (w - 1);
      const fy = 1 - y / (h - 1);
      const c: Oklch = mode === "oklch" ? { l: fy, c: fx * C_MAX, h: hue, alpha: 1 } : rgbToOklch(hsvToRgb({ h: hue, s: fx, v: fy }));
      const i = y * w + x;
      const ok = mode === "hsv" || inSrgb(c);
      inside[i] = ok;
      const { r, g, b } = oklchToRgb(c);
      const o = i * 4;
      img.data[o] = Math.round(Math.min(1, Math.max(0, r)) * 255);
      img.data[o + 1] = Math.round(Math.min(1, Math.max(0, g)) * 255);
      img.data[o + 2] = Math.round(Math.min(1, Math.max(0, b)) * 255);
      img.data[o + 3] = ok ? 255 : 0;
      if (against !== null) pass[i] = (against.role === "text" ? wcagRatio(c, against.colour) : wcagRatio(against.colour, c)) >= 4.5;
    }
  }
  for (let y = 1; y < h; y++) {
    for (let x = 1; x < w; x++) {
      const i = y * w + x;
      const o = i * 4;
      const edge = (a: boolean[]) => a[i] !== a[i - 1] || a[i] !== a[i - w];
      if (mode === "oklch" && edge(inside)) {
        img.data[o] = img.data[o + 1] = img.data[o + 2] = 128;
        img.data[o + 3] = 255;
      } else if (against !== null && inside[i] === true && edge(pass)) {
        const light = y / h < 0.5;
        img.data[o] = img.data[o + 1] = img.data[o + 2] = light ? 0 : 255;
        img.data[o + 3] = 255;
      }
    }
  }
  ctx.putImageData(img, 0, 0);
}

function drawStrip(canvas: HTMLCanvasElement, colourAt: (f: number) => Oklch, checker: boolean) {
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  const { width: w, height: h } = canvas;
  ctx.clearRect(0, 0, w, h);
  if (checker) {
    for (let x = 0; x < w; x += 4) for (let y = 0; y < h; y += 4) {
      ctx.fillStyle = (x + y) % 8 === 0 ? "#ccc" : "#fff";
      ctx.fillRect(x, y, 4, 4);
    }
  }
  for (let x = 0; x < w; x++) {
    ctx.fillStyle = css(colourAt(x / (w - 1)));
    ctx.fillRect(x, 0, 1, h);
  }
}

/** One strip (hue or alpha): a canvas track with a slider thumb. */
function Strip(p: { label: string; value: number; min: number; max: number; step: number; text: (n: number) => string; draw: (c: HTMLCanvasElement) => void; drawKey: string; onChange: (n: number) => void; onEnd: () => void; name: string }) {
  let track!: HTMLDivElement;
  let thumb!: HTMLSpanElement;
  let canvas!: HTMLCanvasElement;
  const value = watched(
    () => p.value,
    (n) => {
      p.onChange(n);
    },
  );
  onMount(() => {
    onCleanup(slider({ track, thumb, value, min: p.min, max: p.max, step: p.step, text: p.text, end: () => { p.onEnd(); } }));
  });
  createEffect(
    on(
      () => p.drawKey,
      () => {
        untrack(() => {
          p.draw(canvas);
        });
      },
    ),
  );
  return (
    <div class="look-strip" data-name={p.name} ref={track}>
      <canvas ref={canvas} width={240} height={12} aria-hidden="true" />
      <span class="look-strip-thumb" ref={thumb} aria-label={p.label} />
    </div>
  );
}

export function ColourPicker(p: PickerProps) {
  const initial = untrack(() => p.value);
  const [mode, setMode] = createSignal<Mode>("oklch");
  const [format, setFormat] = createSignal<Format>("hex");
  const [colour, setColour] = createSignal<Oklch>(initial);
  // Hue is kept apart so it survives passing through grey, where a colour has none.
  const [hue, setHue] = createSignal(initial.c > 0.002 ? initial.h : 250);
  const [hsvHue, setHsvHue] = createSignal(rgbToHsv(oklchToRgb(toSrgbGamut(initial))).h);
  const [typed, setTyped] = createSignal<string | null>(null);
  const [picking, setPicking] = createSignal(false);
  const [recent, setRecent] = createSignal(readRecent());
  let areaEl!: HTMLDivElement;
  let areaThumb!: HTMLSpanElement;
  let canvas!: HTMLCanvasElement;
  let mine: Oklch | null = null;
  const id = makeId("picker");

  createEffect(
    on(
      () => [p.value.l, p.value.c, p.value.h, p.value.alpha] as const,
      () => {
        const v = p.value;
        if (mine !== null && sameColour(mine, v)) return;
        setColour(v);
        if (v.c > 0.002) setHue(v.h);
        const hsv = rgbToHsv(oklchToRgb(toSrgbGamut(v)));
        if (hsv.s > 0.002) setHsvHue(hsv.h);
      },
      { defer: true },
    ),
  );

  const write = (c: Oklch) => {
    mine = c;
    setColour(c);
    if (c.c > 0.002) setHue(c.h);
    const hsvNow = rgbToHsv(oklchToRgb(toSrgbGamut(c)));
    if (hsvNow.s > 0.002) setHsvHue(hsvNow.h);
    setTyped(null);
    p.onChange(formatColour(c, format()));
  };
  const end = () => {
    keepRecent(formatColour(colour(), format()));
    setRecent(readRecent());
    p.onEnd();
  };
  const hsv = createMemo(() => rgbToHsv(oklchToRgb(toSrgbGamut(colour()))));
  const fromHsv = (h: number, s: number, v: number) => ({ ...rgbToOklch(hsvToRgb({ h, s, v })), alpha: colour().alpha });

  const x = watched(
    () => (mode() === "oklch" ? colour().c : hsv().s),
    (n) => {
      write(mode() === "oklch" ? { ...colour(), c: n, h: hue() } : fromHsv(hsvHue(), n, hsv().v));
    },
  );
  const y = watched(
    () => (mode() === "oklch" ? colour().l : hsv().v),
    (n) => {
      write(mode() === "oklch" ? { ...colour(), l: n, h: hue() } : fromHsv(hsvHue(), hsv().s, n));
    },
  );
  createEffect(
    on(mode, (m) => {
      const xMax = m === "oklch" ? C_MAX : 1;
      onCleanup(
        area({
          element: areaEl,
          thumb: areaThumb,
          x: { value: x, min: 0, max: xMax, step: m === "oklch" ? 0.002 : 0.01 },
          y: { value: y, min: 0, max: 1, step: 0.01 },
          text: (a, b) => (m === "oklch" ? `chroma ${a.toFixed(3)}, lightness ${String(Math.round(b * 100))}%` : `saturation ${String(Math.round(a * 100))}%, value ${String(Math.round(b * 100))}%`),
          end,
        }),
      );
    }),
  );
  const areaHue = () => (mode() === "oklch" ? hue() : hsvHue());
  createEffect(
    on(
      () => [mode(), areaHue(), p.against?.colour.l, p.against?.colour.c, p.against?.colour.h, p.against?.role] as const,
      ([m, h]) => {
        drawArea(canvas, m, h, untrack(() => p.against));
      },
    ),
  );

  const gamut = () => gamutOf(colour());
  const contrast = () => {
    const against = p.against;
    if (against === null) return null;
    const [text, bg] = against.role === "text" ? [colour(), against.colour] : [against.colour, { ...colour(), alpha: 1 }];
    const ratio = wcagRatio(text, bg);
    return { ratio, level: wcagLevel(ratio), lc: apcaLc(text, bg) };
  };
  const shown = () => typed() ?? formatColour(colour(), format());
  const takeTyped = () => {
    const t = typed();
    if (t === null) return;
    const c = parseColour(t);
    if (c !== null) {
      write(c);
      end();
    }
    setTyped(null);
  };
  const dropper = async () => {
    const Ctor = eyeDropper();
    setPicking(true);
    p.onPicking?.(true);
    try {
      const got = Ctor === undefined ? await p.pickFromPage() : parseColour((await new Ctor().open()).sRGBHex);
      if (got !== null) {
        write({ ...got, alpha: got.alpha });
        end();
      }
    } catch {
      // The person closed the eyedropper.
    } finally {
      setPicking(false);
      p.onPicking?.(false);
    }
  };
  const stripColour = () => ({ l: Math.min(0.85, Math.max(0.6, colour().l)), c: Math.max(colour().c, 0.12) });

  return (
    <div class="look-picker" role="group" aria-labelledby={id} data-mode={mode()}>
      <div class="look-picker-head">
        <span id={id} class="look-picker-title">
          {p.label}
        </span>
        <Choice<Mode> label="Colour space" value={mode()} onChange={setMode} options={[{ key: "oklch", label: "OKLCH" }, { key: "hsv", label: "HSV" }]} name="mode" />
      </div>
      <div class="look-area" ref={areaEl} data-gamut-edge={mode() === "oklch" ? "" : undefined}>
        <canvas ref={canvas} width={240} height={150} aria-hidden="true" />
        <span class="look-area-thumb" ref={areaThumb} aria-label={`${p.label}: ${mode() === "oklch" ? "chroma and lightness" : "saturation and value"}`} style={{ "--swatch": css({ ...colour(), alpha: 1 }) }} />
      </div>
      <Strip
        name="hue"
        label="Hue"
        value={Math.round(areaHue())}
        min={0}
        max={360}
        step={1}
        text={(n) => `${String(n)}°`}
        drawKey={`${mode()}:${mode() === "oklch" ? `${stripColour().l.toFixed(2)}:${stripColour().c.toFixed(3)}` : ""}`}
        draw={(c) => {
          const s = stripColour();
          const m = mode();
          drawStrip(c, (f) => (m === "oklch" ? toSrgbGamut({ l: s.l, c: s.c, h: f * 360, alpha: 1 }) : rgbToOklch(hsvToRgb({ h: f * 360, s: 1, v: 1 }))), false);
        }}
        onChange={(n) => {
          if (mode() === "oklch") {
            setHue(n);
            write({ ...colour(), h: n });
          } else {
            setHsvHue(n);
            write(fromHsv(n, hsv().s, hsv().v));
          }
        }}
        onEnd={end}
      />
      <Strip
        name="alpha"
        label="Opacity"
        value={Math.round(colour().alpha * 100)}
        min={0}
        max={100}
        step={1}
        text={(n) => `${String(n)}%`}
        drawKey={css({ ...colour(), alpha: 1 })}
        draw={(c) => {
          const now = colour();
          drawStrip(c, (f) => ({ ...now, alpha: f }), true);
        }}
        onChange={(n) => {
          write({ ...colour(), alpha: n / 100 });
        }}
        onEnd={end}
      />
      <div class="look-picker-entry">
        <Choice<Format> label="Format" value={format()} onChange={(f) => { setFormat(f); setTyped(null); }} options={[{ key: "hex", label: "Hex" }, { key: "rgb", label: "RGB" }, { key: "oklch", label: "OKLCH" }]} name="format" />
        <input
          class="look-picker-text"
          aria-label={`${p.label} as ${format()}`}
          value={shown()}
          spellcheck={false}
          autocomplete="off"
          onInput={(e) => { setTyped(e.currentTarget.value); }}
          onBlur={takeTyped}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              takeTyped();
            } else if (e.key === "Escape" && typed() !== null) {
              e.stopPropagation();
              setTyped(null);
            }
          }}
          data-state={typed() !== null && parseColour(typed() ?? "") === null ? "invalid" : undefined}
        />
        <button type="button" class="look-eyedropper" aria-pressed={picking()} onClick={() => void dropper()} title={eyeDropper() ? "Pick a colour from the screen" : "Pick a colour from the page"}>
          <span aria-hidden="true">⌖</span>
          <span class="look-visually-hidden">{eyeDropper() ? "Pick a colour from the screen" : "Pick a colour from the page"}</span>
        </button>
      </div>
      <p class="look-gamut" data-gamut={gamut()}>
        {gamut() === "srgb" ? "In sRGB: every screen shows it" : gamut() === "p3" ? "Wide gamut (Display P3): sRGB screens show the nearest" : "Beyond Display P3: screens show the nearest"}
      </p>
      <Show when={contrast()}>
        {(c) => (
          <dl class="look-contrast" data-level={c().level}>
            <div>
              <dt>WCAG 2</dt>
              <dd>
                <b>{c().ratio.toFixed(2)}:1</b> <span class="look-badge" data-pass={c().level !== "fails" ? "" : undefined}>{c().level === "fails" ? "below AA" : c().level}</span>
              </dd>
            </div>
            <div>
              <dt>APCA</dt>
              <dd>
                <b>Lc {Math.round(c().lc)}</b> <span class="look-badge">{apcaUse(c().lc)}</span>
              </dd>
            </div>
          </dl>
        )}
      </Show>
      <SwatchRow label="Tokens" swatches={p.swatches} onPick={(s) => { mine = s.colour; setColour(s.colour); p.onChange(s.css); p.onEnd(); }} />
      <Show when={recent().length > 0}>
        <SwatchRow
          label="Recent"
          swatches={recent().flatMap((r) => {
            const c = parseColour(r);
            return c === null ? [] : [{ label: r, css: r, colour: c }];
          })}
          onPick={(s) => {
            write(s.colour);
            p.onEnd();
          }}
        />
      </Show>
    </div>
  );
}

function SwatchRow(p: { label: string; swatches: readonly Swatch[]; onPick: (s: Swatch) => void }) {
  const id = makeId("swatches");
  return (
    <div class="look-swatches">
      <span class="look-swatches-label" id={id}>
        {p.label}
      </span>
      <ul aria-labelledby={id}>
        <For each={p.swatches}>
          {(s) => (
            <li>
              <button type="button" class="look-swatch" style={{ "--swatch": css(s.colour) }} aria-label={s.label} title={s.label} onClick={() => { p.onPick(s); }} />
            </li>
          )}
        </For>
      </ul>
    </div>
  );
}

export interface ColourFieldProps extends Omit<PickerProps, "value" | "label"> {
  label: string;
  /** What the sheet sets, or null if nothing. */
  value: string | null;
  /** The colour the page shows now (what `value` resolves to, or the inherited one). */
  resolved: Oklch;
  onReset?: () => void;
  name?: string;
  /** Why the policy drops what's set, shown in place. */
  dropped?: string | undefined;
}

/** A swatch button showing the colour and what's written; pressing it opens the picker beside it. */
export function ColourField(p: ColourFieldProps) {
  let button!: HTMLButtonElement;
  let panel!: HTMLDivElement;
  const open = cell(false);
  const [isOpen, setOpen] = createSignal(false);
  let picking = false;
  onCleanup(open.watch(() => { setOpen(open.get()); }));
  onMount(() => {
    const stops = [
      popover({ element: panel, anchor: button, open, side: "below" }),
      inView({ element: panel, open }),
      dismiss({ elements: [panel, button], to: (v) => { if (!v && !picking) open.set(false); } }),
      focusWhen({ element: panel, when: open }),
    ];
    onCleanup(() => {
      for (const s of stops) s();
    });
  });
  return (
    <div class="look-colour-field" data-name={p.name} data-state={p.value === null ? "inherited" : "set"} data-dropped={p.dropped === undefined ? undefined : ""}>
      <button
        type="button"
        class="look-colour"
        ref={button}
        aria-expanded={isOpen()}
        aria-haspopup="dialog"
        onClick={() => { open.set(!open.get()); }}
      >
        <span class="look-colour-swatch" style={{ "--swatch": css(p.resolved) }} aria-hidden="true" />
        <span class="look-colour-label">{p.label}</span>
        <span class="look-colour-value">{p.value ?? formatColour(p.resolved, "hex")}</span>
      </button>
      <Show when={p.value !== null ? p.onReset : undefined}>
        {(reset) => <button type="button" class="look-reset" aria-label={`Reset ${p.label}`} title={`Reset ${p.label}`} onClick={() => { reset()(); }} />}
      </Show>
      <Show when={p.dropped}>{(d) => <span class="look-dropped" role="note">Not applied: {d()}</span>}</Show>
      <div class="look-popover" ref={panel} role="dialog" aria-label={`${p.label} colour`} tabIndex={-1}>
        <Show when={isOpen()}>
          <ColourPicker
            label={p.label}
            value={p.resolved}
            onChange={(c) => { p.onChange(c); }}
            onEnd={() => { p.onEnd(); }}
            swatches={p.swatches}
            against={p.against}
            pickFromPage={() => p.pickFromPage()}
            onPicking={(on) => { picking = on; }}
          />
        </Show>
      </div>
    </div>
  );
}
