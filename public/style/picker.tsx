/**
 * The colour picker, composed from the headless area and sliders: an OKLCH or HSV area with a hue
 * strip and an alpha strip, entry as hex, rgb or oklch, an eyedropper, swatches from the tokens and
 * recent colours, where the colour is in gamut, and its contrast (WCAG 2 and APCA) against what it
 * is seen with. Every part works from the keyboard. `ColourField` is a swatch button that opens it
 * in a popover (interact's `popover`, `dismiss` and `focusWhen`).
 */
import { cell, dismiss, focusWhen, popover } from "@pterror/interact-list";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "preact/hooks";
import { area } from "./controls/area.ts";
import { useId, useWatched, Choice } from "./controls.tsx";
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
  const track = useRef<HTMLDivElement>(null);
  const thumb = useRef<HTMLSpanElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const value = useWatched(p.value, p.onChange);
  const end = useRef(p.onEnd);
  end.current = p.onEnd;
  useLayoutEffect(() => {
    if (!track.current || !thumb.current) return;
    return slider({ track: track.current, thumb: thumb.current, value, min: p.min, max: p.max, step: p.step, text: p.text, end: () => { end.current(); } });
  }, []);
  useLayoutEffect(() => {
    if (canvas.current) p.draw(canvas.current);
  }, [p.drawKey]);
  return (
    <div class="look-strip" data-name={p.name} ref={track}>
      <canvas ref={canvas} width={240} height={12} aria-hidden="true" />
      <span class="look-strip-thumb" ref={thumb} aria-label={p.label} />
    </div>
  );
}

export function ColourPicker(p: PickerProps) {
  const [mode, setMode] = useState<Mode>("oklch");
  const [format, setFormat] = useState<Format>("hex");
  const [colour, setColour] = useState<Oklch>(p.value);
  // Hue is kept apart so it survives passing through grey, where a colour has none.
  const [hue, setHue] = useState(p.value.c > 0.002 ? p.value.h : 250);
  const [hsvHue, setHsvHue] = useState(rgbToHsv(oklchToRgb(toSrgbGamut(p.value))).h);
  const [typed, setTyped] = useState<string | null>(null);
  const [picking, setPicking] = useState(false);
  const [recent, setRecent] = useState(readRecent);
  const areaEl = useRef<HTMLDivElement>(null);
  const areaThumb = useRef<HTMLSpanElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const mine = useRef<Oklch | null>(null);
  const id = useId("picker");

  useEffect(() => {
    if (mine.current !== null && sameColour(mine.current, p.value)) return;
    setColour(p.value);
    if (p.value.c > 0.002) setHue(p.value.h);
    const hsv = rgbToHsv(oklchToRgb(toSrgbGamut(p.value)));
    if (hsv.s > 0.002) setHsvHue(hsv.h);
  }, [p.value.l, p.value.c, p.value.h, p.value.alpha]);

  const write = (c: Oklch) => {
    mine.current = c;
    setColour(c);
    if (c.c > 0.002) setHue(c.h);
    const hsvNow = rgbToHsv(oklchToRgb(toSrgbGamut(c)));
    if (hsvNow.s > 0.002) setHsvHue(hsvNow.h);
    setTyped(null);
    p.onChange(formatColour(c, format));
  };
  const end = () => {
    keepRecent(formatColour(colour, format));
    setRecent(readRecent());
    p.onEnd();
  };
  const hsv = rgbToHsv(oklchToRgb(toSrgbGamut(colour)));
  const fromHsv = (h: number, s: number, v: number) => ({ ...rgbToOklch(hsvToRgb({ h, s, v })), alpha: colour.alpha });

  const xVal = mode === "oklch" ? colour.c : hsv.s;
  const yVal = mode === "oklch" ? colour.l : hsv.v;
  const x = useWatched(xVal, (n) => {
    write(mode === "oklch" ? { ...colour, c: n, h: hue } : fromHsv(hsvHue, n, hsv.v));
  });
  const y = useWatched(yVal, (n) => {
    write(mode === "oklch" ? { ...colour, l: n, h: hue } : fromHsv(hsvHue, hsv.s, n));
  });
  const endRef = useRef(end);
  endRef.current = end;
  useLayoutEffect(() => {
    if (!areaEl.current || !areaThumb.current) return;
    const xMax = mode === "oklch" ? C_MAX : 1;
    return area({
      element: areaEl.current,
      thumb: areaThumb.current,
      x: { value: x, min: 0, max: xMax, step: mode === "oklch" ? 0.002 : 0.01 },
      y: { value: y, min: 0, max: 1, step: 0.01 },
      text: (a, b) => (mode === "oklch" ? `chroma ${a.toFixed(3)}, lightness ${String(Math.round(b * 100))}%` : `saturation ${String(Math.round(a * 100))}%, value ${String(Math.round(b * 100))}%`),
      end: () => {
        endRef.current();
      },
    });
  }, [mode]);
  const areaHue = mode === "oklch" ? hue : hsvHue;
  useLayoutEffect(() => {
    if (canvas.current) drawArea(canvas.current, mode, areaHue, p.against);
  }, [mode, areaHue, p.against?.colour.l, p.against?.colour.c, p.against?.colour.h, p.against?.role]);

  const gamut = gamutOf(colour);
  const contrast =
    p.against === null
      ? null
      : (() => {
          const [text, bg] = p.against.role === "text" ? [colour, p.against.colour] : [p.against.colour, { ...colour, alpha: 1 }];
          const ratio = wcagRatio(text, bg);
          return { ratio, level: wcagLevel(ratio), lc: apcaLc(text, bg) };
        })();
  const shown = typed ?? formatColour(colour, format);
  const takeTyped = () => {
    if (typed === null) return;
    const c = parseColour(typed);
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

  return (
    <div class="look-picker" role="group" aria-labelledby={id} data-mode={mode}>
      <div class="look-picker-head">
        <span id={id} class="look-picker-title">
          {p.label}
        </span>
        <Choice<Mode> label="Colour space" value={mode} onChange={setMode} options={[{ key: "oklch", label: "OKLCH" }, { key: "hsv", label: "HSV" }]} name="mode" />
      </div>
      <div class="look-area" ref={areaEl} data-gamut-edge={mode === "oklch" ? "" : undefined}>
        <canvas ref={canvas} width={240} height={150} aria-hidden="true" />
        <span class="look-area-thumb" ref={areaThumb} aria-label={`${p.label}: ${mode === "oklch" ? "chroma and lightness" : "saturation and value"}`} style={{ "--swatch": css({ ...colour, alpha: 1 }) }} />
      </div>
      <Strip
        name="hue"
        label="Hue"
        value={Math.round(areaHue)}
        min={0}
        max={360}
        step={1}
        text={(n) => `${String(n)}°`}
        drawKey={`${mode}:${mode === "oklch" ? `${Math.min(0.85, Math.max(0.6, colour.l)).toFixed(2)}:${Math.max(colour.c, 0.12).toFixed(3)}` : ""}`}
        draw={(c) => {
          drawStrip(c, (f) => (mode === "oklch" ? toSrgbGamut({ l: Math.min(0.85, Math.max(0.6, colour.l)), c: Math.max(colour.c, 0.12), h: f * 360, alpha: 1 }) : rgbToOklch(hsvToRgb({ h: f * 360, s: 1, v: 1 }))), false);
        }}
        onChange={(n) => {
          if (mode === "oklch") {
            setHue(n);
            write({ ...colour, h: n });
          } else {
            setHsvHue(n);
            write(fromHsv(n, hsv.s, hsv.v));
          }
        }}
        onEnd={end}
      />
      <Strip
        name="alpha"
        label="Opacity"
        value={Math.round(colour.alpha * 100)}
        min={0}
        max={100}
        step={1}
        text={(n) => `${String(n)}%`}
        drawKey={css({ ...colour, alpha: 1 })}
        draw={(c) => {
          drawStrip(c, (f) => ({ ...colour, alpha: f }), true);
        }}
        onChange={(n) => {
          write({ ...colour, alpha: n / 100 });
        }}
        onEnd={end}
      />
      <div class="look-picker-entry">
        <Choice<Format> label="Format" value={format} onChange={(f) => { setFormat(f); setTyped(null); }} options={[{ key: "hex", label: "Hex" }, { key: "rgb", label: "RGB" }, { key: "oklch", label: "OKLCH" }]} name="format" />
        <input
          class="look-picker-text"
          aria-label={`${p.label} as ${format}`}
          value={shown}
          spellcheck={false}
          autocomplete="off"
          onInput={(e) => { setTyped(e.currentTarget.value); }}
          onBlur={takeTyped}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              takeTyped();
            } else if (e.key === "Escape" && typed !== null) {
              e.stopPropagation();
              setTyped(null);
            }
          }}
          data-state={typed !== null && parseColour(typed) === null ? "invalid" : undefined}
        />
        <button type="button" class="look-eyedropper" aria-pressed={picking} onClick={() => void dropper()} title={eyeDropper() ? "Pick a colour from the screen" : "Pick a colour from the page"}>
          <span aria-hidden="true">⌖</span>
          <span class="look-visually-hidden">{eyeDropper() ? "Pick a colour from the screen" : "Pick a colour from the page"}</span>
        </button>
      </div>
      <p class="look-gamut" data-gamut={gamut}>
        {gamut === "srgb" ? "In sRGB: every screen shows it" : gamut === "p3" ? "Wide gamut (Display P3): sRGB screens show the nearest" : "Beyond Display P3: screens show the nearest"}
      </p>
      {contrast !== null && (
        <dl class="look-contrast" data-level={contrast.level}>
          <div>
            <dt>WCAG 2</dt>
            <dd>
              <b>{contrast.ratio.toFixed(2)}:1</b> <span class="look-badge" data-pass={contrast.level !== "fails" ? "" : undefined}>{contrast.level === "fails" ? "below AA" : contrast.level}</span>
            </dd>
          </div>
          <div>
            <dt>APCA</dt>
            <dd>
              <b>Lc {Math.round(contrast.lc)}</b> <span class="look-badge">{apcaUse(contrast.lc)}</span>
            </dd>
          </div>
        </dl>
      )}
      <SwatchRow label="Tokens" swatches={p.swatches} onPick={(s) => { mine.current = s.colour; setColour(s.colour); p.onChange(s.css); p.onEnd(); }} />
      {recent.length > 0 && (
        <SwatchRow
          label="Recent"
          swatches={recent.flatMap((r) => {
            const c = parseColour(r);
            return c === null ? [] : [{ label: r, css: r, colour: c }];
          })}
          onPick={(s) => {
            write(s.colour);
            p.onEnd();
          }}
        />
      )}
    </div>
  );
}

function SwatchRow(p: { label: string; swatches: readonly Swatch[]; onPick: (s: Swatch) => void }) {
  const id = useId("swatches");
  return (
    <div class="look-swatches">
      <span class="look-swatches-label" id={id}>
        {p.label}
      </span>
      <ul aria-labelledby={id}>
        {p.swatches.map((s) => (
          <li key={s.css}>
            <button type="button" class="look-swatch" style={{ "--swatch": css(s.colour) }} aria-label={s.label} title={s.label} onClick={() => { p.onPick(s); }} />
          </li>
        ))}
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

/**
 * An anchor for `popover` that keeps the popover on screen: under the button if it fits there,
 * otherwise above it, moved in from the right edge.
 */
function fitted(button: HTMLElement, pop: HTMLElement) {
  return {
    getBoundingClientRect: () => {
      const b = button.getBoundingClientRect();
      const h = pop.offsetHeight || 480;
      const w = pop.offsetWidth || 300;
      const below = b.bottom + h + 8 <= innerHeight;
      const top = below ? b.bottom : Math.max(8, b.top - h - 12);
      const left = Math.max(8, Math.min(b.left, innerWidth - w - 8));
      return { left, right: left, top, bottom: top };
    },
  };
}

/** A swatch button showing the colour and what's written; pressing it opens the picker beside it. */
export function ColourField(p: ColourFieldProps) {
  const button = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const open = useMemo(() => cell(false), []);
  const [isOpen, setOpen] = useState(false);
  const picking = useRef(false);
  useEffect(() => open.watch(() => { setOpen(open.get()); }), []);
  useLayoutEffect(() => {
    const el = panel.current;
    const anchor = button.current;
    if (!el || !anchor) return;
    const stops = [
      popover({ element: el, anchor: fitted(anchor, el), open, side: "below" }),
      dismiss({ elements: [el, anchor], to: (v) => { if (!v && !picking.current) open.set(false); } }),
      focusWhen({ element: el, when: { get: open.get, watch: (l) => open.watch(() => { l(); }) } }),
    ];
    return () => {
      stops.forEach((s) => {
        s();
      });
    };
  }, []);
  return (
    <div class="look-colour-field" data-name={p.name} data-state={p.value === null ? "inherited" : "set"} data-dropped={p.dropped === undefined ? undefined : ""}>
      <button
        type="button"
        class="look-colour"
        ref={button}
        aria-expanded={isOpen}
        aria-haspopup="dialog"
        onClick={() => { open.set(!open.get()); }}
      >
        <span class="look-colour-swatch" style={{ "--swatch": css(p.resolved) }} aria-hidden="true" />
        <span class="look-colour-label">{p.label}</span>
        <span class="look-colour-value">{p.value ?? formatColour(p.resolved, "hex")}</span>
      </button>
      {p.value !== null && p.onReset && <button type="button" class="look-reset" aria-label={`Reset ${p.label}`} title={`Reset ${p.label}`} onClick={p.onReset} />}
      {p.dropped !== undefined && <span class="look-dropped" role="note">Not applied: {p.dropped}</span>}
      <div class="look-popover" ref={panel} role="dialog" aria-label={`${p.label} colour`} tabIndex={-1}>
        {isOpen && <ColourPicker {...p} value={p.resolved} label={p.label} onPicking={(on) => { picking.current = on; }} />}
      </div>
    </div>
  );
}
