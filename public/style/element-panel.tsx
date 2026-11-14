/**
 * The element level: what a picked element looks like, in design-tool terms. A box diagram whose
 * sides drag, corners, fill, type with previews, flex and grid layout as direction, alignment and
 * gap, border and shadow with previews, opacity and blend. Every control writes to `selector`
 * (the scope and state chosen above it), or, in token scope, to the token the property comes
 * from. A value the sheet sets is marked as set, with a reset; anything else shows what the page
 * has now. What the policy drops is said beside the control.
 */
import { For, Show } from "solid-js";
import { Choice, Scrub, Slider, type Option } from "./controls.tsx";
import { droppedAt, type SheetEdit } from "./edit.ts";
import { declared } from "./model.ts";
import { ColourField } from "./picker.tsx";
import { readShadows, SHADOW_PRESETS, writeShadows, type Shadow } from "./shadow.ts";
import { FONT_PAIRS } from "./theme.ts";
import type { Oklch } from "./colour.ts";

export type Sides = "each" | "opposite" | "all";
export type Side = "top" | "right" | "bottom" | "left";
export const SIDES: readonly Side[] = ["top", "right", "bottom", "left"];
const OPPOSITE: Record<Side, Side> = { top: "bottom", bottom: "top", left: "right", right: "left" };

export interface ElementPanelProps {
  edit: SheetEdit;
  /** The element's computed style, read again whenever the page may have drawn it anew. */
  now: () => CSSStyleDeclaration;
  /** Where class and element scope write, already in the chosen state. */
  selector: string;
  /** In token scope, the token a property's value comes from on this element. */
  tokenFor: ((property: string) => string | null) | null;
  /** The colour the element is seen on. */
  seenOn: Oklch;
  sides: Sides;
  onSides: (s: Sides) => void;
}

/** The sides a change to one side reaches. */
export const reach = (side: Side, sides: Sides): Side[] => (sides === "all" ? [...SIDES] : sides === "opposite" ? [side, OPPOSITE[side]] : [side]);

/**
 * The declarations that set `kind` on `sides` to `px`. A shorthand the rule declares is written
 * out as longhands first (with what the page has now), so a longhand after it can't be undone by it.
 */
export function sideDecls(edit: SheetEdit, selector: string, kind: "padding" | "margin", sides: readonly Side[], px: number | null, now: CSSStyleDeclaration): [string, string | null][] {
  const out: [string, string | null][] = [];
  if (declared(edit.rules, selector, kind) !== undefined) {
    out.push([kind, null]);
    for (const s of SIDES) if (!sides.includes(s)) out.push([`${kind}-${s}`, now.getPropertyValue(`${kind}-${s}`)]);
  }
  for (const s of sides) out.push([`${kind}-${s}`, px === null ? null : `${String(px)}px`]);
  return out;
}

const px = (v: string) => {
  const n = parseFloat(v);
  return Number.isFinite(n) ? n : 0;
};

export function ElementPanel(p: ElementPanelProps) {
  const { edit } = p;
  const now = () => p.now();
  const target = (property: string): [string, string] => {
    const token = p.tokenFor?.(property) ?? null;
    return token === null ? [p.selector, property] : [edit.tokenSelector, token];
  };
  const own = (property: string) => {
    const [s, prop] = target(property);
    return declared(edit.rules, s, prop)?.value ?? null;
  };
  const put = (property: string, value: string | null, group?: string) => {
    const [s, prop] = target(property);
    edit.set(s, prop, value, group);
  };
  const choose = (property: string, value: string | null) => {
    put(property, value);
    edit.end();
  };
  const dropped = (property: string) => {
    const [s, prop] = target(property);
    return droppedAt(edit, s, prop);
  };
  const ownNumber = (property: string) => {
    const v = own(property);
    if (v === null) return null;
    const n = parseFloat(v);
    return Number.isFinite(n) ? n : null;
  };
  const scrub = (property: string, label: string, unit: string, step: number, opts: { min?: number; max?: number; glyph?: string; unitless?: boolean } = {}) => (
    <Scrub
      name={property}
      label={label}
      {...(opts.glyph !== undefined ? { glyph: opts.glyph } : {})}
      value={ownNumber(property)}
      placeholder={opts.unitless === true ? px(now().getPropertyValue(property)) / (px(now().fontSize) || 1) : px(now().getPropertyValue(property))}
      unit={unit}
      step={step}
      {...(opts.min !== undefined ? { min: opts.min } : {})}
      {...(opts.max !== undefined ? { max: opts.max } : {})}
      onChange={(n) => { put(property, n === null ? null : `${String(n)}${unit}`, `el:${property}`); }}
      onEnd={edit.end}
    />
  );
  const reset = (properties: readonly string[], label: string) => (
    <Show when={properties.some((x) => own(x) !== null)}>
      <button type="button" class="look-reset" aria-label={`Reset ${label}`} title={`Reset ${label}`} onClick={() => { edit.setAll(p.selector, properties.map((x) => [x, null] as const)); edit.end(); }} />
    </Show>
  );
  const note = (property: string) => (
    <Show when={dropped(property)}>
      {(d) => (
        <p class="look-dropped" role="note">
          {property} not applied: {d()}
        </p>
      )}
    </Show>
  );
  const colour = (property: string, label: string, role: "text" | "background") => {
    const value = () => own(property);
    const token = () => p.tokenFor?.(property) ?? null;
    return (
      <ColourField
        name={property}
        label={token() === null ? label : `${label} (token ${String(token())})`}
        value={value()}
        resolved={((v) => (v === null ? null : edit.resolve(v)))(value()) ?? edit.resolve(now().getPropertyValue(property)) ?? { l: 0.5, c: 0, h: 0, alpha: 1 }}
        swatches={edit.swatches}
        against={role === "text" ? { colour: p.seenOn, role: "text" } : { colour: edit.resolve(now().color) ?? { l: 0, c: 0, h: 0, alpha: 1 }, role: "background" }}
        pickFromPage={edit.pickFromPage}
        dropped={dropped(property)}
        onChange={(css) => { put(property, css, `el:${property}`); }}
        onEnd={edit.end}
        onReset={() => { choose(property, null); }}
      />
    );
  };

  const flex = () => now().display.includes("flex");
  const grid = () => now().display.includes("grid");
  const direction = () => now().flexDirection;
  const norm = (v: string) => (v === "flex-start" || v === "start" || v === "left" || v === "normal" ? "start" : v === "flex-end" || v === "end" || v === "right" ? "end" : v === "center" ? "center" : null);
  const axes = (): [string, string] => (grid() ? ["justify-items", "align-items"] : direction().startsWith("column") ? ["align-items", "justify-content"] : ["justify-content", "align-items"]);
  const aligned = () => {
    const [xProp, yProp] = axes();
    const x = norm(now().getPropertyValue(xProp));
    const y = norm(now().getPropertyValue(yProp));
    return x !== null && y !== null ? `${x} ${y}` : null;
  };
  const cells: Option<string>[] = ["start", "center", "end"].flatMap((y) => ["start", "center", "end"].map((x) => ({ key: `${x} ${y}`, label: `${x === "start" ? "left" : x === "end" ? "right" : "centre"}, ${y === "start" ? "top" : y === "end" ? "bottom" : "middle"}`, preview: <span class="look-align-dot" /> })));
  const shadows = () => readShadows(own("box-shadow") ?? now().boxShadow);
  const first = (): Shadow => shadows()?.[0] ?? { inset: false, x: 0, y: 4, blur: 14, spread: 0, colour: "var(--shadow-ink)" };
  const setFirst = (s: Partial<Shadow>, group: string) => {
    put("box-shadow", writeShadows([{ ...first(), ...s }, ...(shadows()?.slice(1) ?? [])]), group);
  };
  const shadowPreset = () => SHADOW_PRESETS.find((s) => writeShadows(s.layers) === (own("box-shadow") ?? ""));
  const fontKey = () => {
    const v = own("font-family");
    if (v === null) return null;
    if (v === "var(--font)") return "body";
    if (v === "var(--font-heading)") return "heading";
    return FONT_PAIRS.find((f) => f.body.replace(/\s+/g, " ") === v.replace(/\s+/g, " "))?.key ?? null;
  };

  return (
    <div class="look-element">
      <section class="look-section" aria-labelledby="look-box-h">
        <h3 id="look-box-h">
          Box {reset(["padding", "margin", ...SIDES.flatMap((s) => [`padding-${s}`, `margin-${s}`])], "spacing")}
        </h3>
        <BoxDiagram {...p} />
        {note("padding")}
        {note("margin")}
      </section>

      <section class="look-section" aria-labelledby="look-corners-h">
        <h3 id="look-corners-h">Corners {reset(["border-radius"], "corners")}</h3>
        <div class="look-row">
          <span class="look-corner-preview" style={{ "--r": now().borderTopLeftRadius }} aria-hidden="true" />
          {scrub("border-radius", "Corner radius", "px", 1, { min: 0, glyph: "◜" })}
        </div>
        {note("border-radius")}
      </section>

      <section class="look-section" aria-labelledby="look-fill-h">
        <h3 id="look-fill-h">Fill</h3>
        {colour("background-color", "Background", "background")}
        {colour("color", "Text", "text")}
      </section>

      <section class="look-section" aria-labelledby="look-type-el-h">
        <h3 id="look-type-el-h">Type {reset(["font-family", "font-size", "font-weight", "line-height", "letter-spacing", "text-transform", "text-align"], "type")}</h3>
        <Choice
          label="Font"
          name="font-family"
          look="gallery"
          columns={3}
          value={fontKey()}
          onChange={(k) => { choose("font-family", k === "body" ? "var(--font)" : k === "heading" ? "var(--font-heading)" : (FONT_PAIRS.find((f) => f.key === k)?.body ?? null)); }}
          options={[
            { key: "body", label: "Theme body", preview: <span class="look-font" style={{ "--heading": "var(--font)" }}><b>Aa</b><span>Body</span></span> },
            { key: "heading", label: "Theme heading", preview: <span class="look-font" style={{ "--heading": "var(--font-heading)" }}><b>Aa</b><span>Heading</span></span> },
            ...FONT_PAIRS.filter((f) => f.key !== "system").map((f) => ({ key: f.key, label: f.label, preview: <span class="look-font" style={{ "--heading": f.body }}><b>Aa</b><span>{f.label}</span></span> })),
          ]}
        />
        {note("font-family")}
        <div class="look-grid2">
          {scrub("font-size", "Size", "px", 1, { min: 1, glyph: "Aa" })}
          {scrub("line-height", "Line height", "", 0.05, { min: 0, glyph: "↕", unitless: true })}
          {scrub("letter-spacing", "Letter spacing", "px", 0.1, { glyph: "↔" })}
        </div>
        <Choice
          label="Weight"
          name="font-weight"
          look="gallery"
          columns={6}
          value={own("font-weight")}
          onChange={(k) => { choose("font-weight", k); }}
          options={["300", "400", "500", "600", "700", "800"].map((w) => ({ key: w, label: `Weight ${w}`, preview: <span class="look-weight" style={{ "font-weight": w }}>Aa</span> }))}
        />
        <div class="look-row">
          <Choice label="Case" name="text-transform" value={own("text-transform")} onChange={(k) => { choose("text-transform", k); }} options={[{ key: "none", label: "As written", preview: <span>Aa</span> }, { key: "uppercase", label: "Upper case", preview: <span>AA</span> }, { key: "lowercase", label: "Lower case", preview: <span>aa</span> }, { key: "capitalize", label: "Capitalised", preview: <span>Aa Bb</span> }]} />
          <Choice label="Align" name="text-align" value={own("text-align")} onChange={(k) => { choose("text-align", k); }} options={["start", "center", "end", "justify"].map((a) => ({ key: a, label: `Align ${a}`, preview: <span class="look-text-align" data-align={a}><i /><i /><i /></span> }))} />
        </div>
      </section>

      <section class="look-section" aria-labelledby="look-layout-h">
        <h3 id="look-layout-h">Layout {reset(["display", "flex-direction", "flex-wrap", "justify-content", "justify-items", "align-items", "gap", "grid-template-columns"], "layout")}</h3>
        <Choice
          label="Display"
          name="display"
          value={own("display")}
          onChange={(k) => { choose("display", k); }}
          options={[
            { key: "block", label: "Block", preview: <span class="look-display" data-d="block"><i /><i /></span> },
            { key: "flex", label: "Flex", preview: <span class="look-display" data-d="flex"><i /><i /><i /></span> },
            { key: "grid", label: "Grid", preview: <span class="look-display" data-d="grid"><i /><i /><i /><i /></span> },
            { key: "inline", label: "Inline", preview: <span class="look-display" data-d="inline"><i /></span> },
            { key: "none", label: "Hidden", preview: <span class="look-display" data-d="none"><i /></span> },
          ]}
        />
        <Show when={flex()}>
          <div class="look-row">
            <Choice label="Direction" name="flex-direction" value={own("flex-direction") ?? direction()} onChange={(k) => { choose("flex-direction", k); }} options={[{ key: "row", label: "Across", preview: <span>→</span> }, { key: "column", label: "Down", preview: <span>↓</span> }, { key: "row-reverse", label: "Across, reversed", preview: <span>←</span> }, { key: "column-reverse", label: "Up", preview: <span>↑</span> }]} />
            <Choice label="Wrap" name="flex-wrap" value={own("flex-wrap") ?? now().flexWrap} onChange={(k) => { choose("flex-wrap", k); }} options={[{ key: "nowrap", label: "One line", preview: <span>⟶</span> }, { key: "wrap", label: "Wrap", preview: <span>↩</span> }]} />
          </div>
        </Show>
        <Show when={flex() || grid()}>
          <div class="look-row">
            <Choice
              label="Alignment"
              name="align"
              look="gallery"
              columns={3}
              value={aligned()}
              onChange={(k) => {
                const [x = "start", y = "start"] = k.split(" ");
                const [xProp, yProp] = axes();
                edit.setAll(p.selector, [[xProp, x], [yProp, y]]);
                edit.end();
              }}
              options={cells}
            />
            <div class="look-col">
              <Show when={flex()}>
                <Choice
                  label="Distribute"
                  name="distribute"
                  value={own("justify-content")}
                  onChange={(k) => { choose("justify-content", k); }}
                  options={[{ key: "start", label: "Packed", preview: <span class="look-dist" data-d="start"><i /><i /><i /></span> }, { key: "space-between", label: "Space between", preview: <span class="look-dist" data-d="space-between"><i /><i /><i /></span> }, { key: "space-evenly", label: "Space evenly", preview: <span class="look-dist" data-d="space-evenly"><i /><i /><i /></span> }]}
                />
              </Show>
              {scrub("gap", "Gap", "px", 1, { min: 0, glyph: "⇹" })}
              <Show when={grid()}>
                <Scrub
                  name="grid-columns"
                  label="Columns"
                  glyph="▥"
                  value={(() => {
                    const m = /^repeat\((\d+),/.exec(own("grid-template-columns") ?? "");
                    return m?.[1] === undefined ? null : Number(m[1]);
                  })()}
                  placeholder={now().gridTemplateColumns.split(" ").filter((x) => x !== "").length}
                  unit=""
                  step={1}
                  min={1}
                  max={12}
                  onChange={(n) => { put("grid-template-columns", n === null ? null : `repeat(${String(Math.round(n))}, minmax(0, 1fr))`, "el:grid-columns"); }}
                  onEnd={edit.end}
                />
              </Show>
            </div>
          </div>
        </Show>
      </section>

      <section class="look-section" aria-labelledby="look-border-h">
        <h3 id="look-border-h">Border {reset(["border-width", "border-style", "border-color"], "border")}</h3>
        <div class="look-row">
          {scrub("border-width", "Border width", "px", 1, { min: 0, glyph: "▭" })}
          <Choice
            label="Border style"
            name="border-style"
            value={own("border-style")}
            onChange={(k) => { choose("border-style", k); }}
            options={(["none", "solid", "dashed", "dotted", "double"] as const).map((s) => ({ key: s, label: s, preview: <span class="look-line" style={{ "border-top-style": s }} /> }))}
          />
        </div>
        {colour("border-color", "Border", "background")}
        {note("border-width")}
      </section>

      <section class="look-section" aria-labelledby="look-shadow-h">
        <h3 id="look-shadow-h">Shadow {reset(["box-shadow"], "shadow")}</h3>
        <Choice
          label="Shadow"
          name="shadow"
          look="gallery"
          columns={3}
          value={shadowPreset()?.name ?? null}
          onChange={(k) => { choose("box-shadow", writeShadows(SHADOW_PRESETS.find((s) => s.name === k)?.layers ?? [])); }}
          options={SHADOW_PRESETS.map((s) => ({ key: s.name, label: s.name, preview: <span class="look-shadow-tile" style={{ "box-shadow": writeShadows(s.layers) }}>{s.name}</span> }))}
        />
        <Show when={shadows() !== null} fallback={<p class="look-note">Written in the CSS as {own("box-shadow")}</p>}>
          <Show when={(shadows()?.length ?? 0) > 0}>
            <div class="look-shadow-layer">
              <div class="look-grid2">
                <Scrub name="shadow-x" label="Shadow x" glyph="x" value={first().x} placeholder={first().x} unit="px" step={1} onChange={(n) => { setFirst({ x: n ?? 0 }, "el:shadow-x"); }} onEnd={edit.end} />
                <Scrub name="shadow-y" label="Shadow y" glyph="y" value={first().y} placeholder={first().y} unit="px" step={1} onChange={(n) => { setFirst({ y: n ?? 0 }, "el:shadow-y"); }} onEnd={edit.end} />
                <Scrub name="shadow-blur" label="Blur" glyph="◌" value={first().blur} placeholder={first().blur} unit="px" step={1} min={0} onChange={(n) => { setFirst({ blur: n ?? 0 }, "el:shadow-blur"); }} onEnd={edit.end} />
                <Scrub name="shadow-spread" label="Spread" glyph="◎" value={first().spread} placeholder={first().spread} unit="px" step={1} onChange={(n) => { setFirst({ spread: n ?? 0 }, "el:shadow-spread"); }} onEnd={edit.end} />
              </div>
              <div class="look-row">
                <ColourField name="shadow-colour" label="Shadow colour" value={first().colour} resolved={edit.resolve(first().colour) ?? { l: 0, c: 0, h: 0, alpha: 0.2 }} swatches={edit.swatches} against={null} pickFromPage={edit.pickFromPage} onChange={(css) => { setFirst({ colour: css }, "el:shadow-colour"); }} onEnd={edit.end} />
                <Choice label="Shadow side" name="shadow-inset" value={first().inset ? "inset" : "outset"} onChange={(k) => { setFirst({ inset: k === "inset" }, "el:shadow-inset"); edit.end(); }} options={[{ key: "outset", label: "Outside" }, { key: "inset", label: "Inside" }]} />
              </div>
            </div>
          </Show>
        </Show>
        {note("box-shadow")}
      </section>

      <section class="look-section" aria-labelledby="look-effects-h">
        <h3 id="look-effects-h">Effects {reset(["opacity", "mix-blend-mode"], "effects")}</h3>
        <Slider label="Opacity" name="opacity" value={Math.round((ownNumber("opacity") ?? px(now().opacity)) * 100)} min={0} max={100} step={1} text={(n) => `${String(n)}%`} onChange={(n) => { put("opacity", String(n / 100), "el:opacity"); }} onEnd={edit.end} />
        <Choice
          label="Blend"
          name="mix-blend-mode"
          look="gallery"
          columns={4}
          value={own("mix-blend-mode")}
          onChange={(k) => { choose("mix-blend-mode", k); }}
          options={(["normal", "multiply", "screen", "overlay", "darken", "lighten", "difference", "luminosity"] as const).map((m) => ({ key: m, label: m, preview: <span class="look-blend"><i /><i style={{ "mix-blend-mode": m }} /><b>{m}</b></span> }))}
        />
      </section>
    </div>
  );
}

/** Margin, border, padding and content as nested boxes, each side a value that drags. */
function BoxDiagram(p: ElementPanelProps) {
  const { edit } = p;
  const now = () => p.now();
  const side = (kind: "padding" | "margin", s: Side) => {
    const property = `${kind}-${s}`;
    const v = () => declared(edit.rules, p.selector, property)?.value ?? declared(edit.rules, p.selector, kind)?.value ?? null;
    const isSet = () => v() !== null;
    return (
      <span class="look-box-side" data-side={s}>
        <Scrub
          name={property}
          label={`${kind} ${s}`}
          glyph={s === "top" || s === "bottom" ? "↕" : "↔"}
          value={isSet() && Number.isFinite(parseFloat(v() ?? "")) ? px(now().getPropertyValue(property)) : null}
          state={isSet() ? "set" : "inherited"}
          placeholder={px(now().getPropertyValue(property))}
          unit=""
          step={1}
          {...(kind === "padding" ? { min: 0 } : {})}
          onChange={(value) => { edit.setAll(p.selector, sideDecls(edit, p.selector, kind, reach(s, p.sides), value, now()), `box:${property}`); }}
          onEnd={edit.end}
        />
      </span>
    );
  };
  return (
    <div class="look-box-wrap">
      <Choice<Sides> label="Sides" name="sides" value={p.sides} onChange={p.onSides} options={[{ key: "each", label: "Each side" }, { key: "opposite", label: "Opposite sides" }, { key: "all", label: "All sides" }]} />
      <div class="look-box" data-layer="margin">
        <span class="look-box-name">margin</span>
        <For each={SIDES}>{(s) => side("margin", s)}</For>
        <div class="look-box" data-layer="border">
          <span class="look-box-name">border {px(now().borderTopWidth) > 0 ? String(px(now().borderTopWidth)) : ""}</span>
          <div class="look-box" data-layer="padding">
            <span class="look-box-name">padding</span>
            <For each={SIDES}>{(s) => side("padding", s)}</For>
            <div class="look-box-content">
              {String(Math.round(px(now().width)))} × {String(Math.round(px(now().height)))}
            </div>
          </div>
        </div>
      </div>
      <p class="look-hint">Drag a number, or the handles on the page. Shift on the page moves every side, Alt the opposite side too.</p>
    </div>
  );
}
