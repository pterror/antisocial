/**
 * The theme level: presets as rendered previews, then accent and base colour, light or dark,
 * density, corners, fonts, background and motion. Each writes one or two tokens in the sheet's
 * token rule, and the page follows at once. Every derived token can still be set on its own
 * under "Every token".
 */
import { createMemo, For, Match, Show, Switch } from "solid-js";
import { Choice, Slider, type Option } from "./controls.tsx";
import { droppedAt, type SheetEdit } from "./edit.ts";
import { ColourField } from "./picker.tsx";
import {
  DEFAULT_INK,
  DENSITIES,
  declarationsOf,
  FONT_PAIRS,
  MOTIONS,
  PATTERN_NAMES,
  PRESETS,
  previewVars,
  readTheme,
  SCHEMES,
  backdropCss,
  type Backdrop,
  type PatternName,
  type ThemeSettings,
} from "./theme.ts";
import { TOKENS } from "./tokens.ts";
import { declared } from "./model.ts";
import type { Oklch } from "./colour.ts";

export interface ThemePanelProps {
  edit: SheetEdit;
  /** A token's value as the page has it now, for what to show while nothing is set. */
  current: (token: string) => string;
}

const same = (a: ThemeSettings, b: ThemeSettings) => JSON.stringify(declarationsOf(a)) === JSON.stringify(declarationsOf(b));

/** A small page drawn with a theme's tokens: the `[data-theme-scope]` rules in chrome.css derive the rest from what's set on it. */
export function Sample(p: { settings: ThemeSettings; label?: string }) {
  const vars = previewVars(p.settings);
  const scheme = vars["color-scheme"];
  const style: Record<string, string> = { ...vars, ...(scheme === undefined ? {} : { colorScheme: scheme }) };
  delete style["color-scheme"];
  return (
    <span class="look-sample" data-theme-scope="" style={style} aria-hidden="true">
      <span class="look-sample-card">
        <span class="look-sample-avatar" />
        <span class="look-sample-lines">
          <span class="look-sample-heading">Aa</span>
          <span class="look-sample-text">The quick brown fox</span>
        </span>
      </span>
      <span class="look-sample-bar">
        <span class="look-sample-chip" />
        <span class="look-sample-button">Post</span>
      </span>
      <Show when={p.label}>{(l) => <span class="look-sample-name">{l()}</span>}</Show>
    </span>
  );
}

export function ThemePanel(props: ThemePanelProps) {
  const { edit } = props;
  const sel = edit.tokenSelector;
  const theme = createMemo(() => readTheme(edit.rules, sel));
  const write = (s: Partial<ThemeSettings>, group?: string) => {
    edit.setAll(sel, declarationsOf(s), group);
  };
  const choose = (s: Partial<ThemeSettings>) => {
    write(s);
    edit.end();
  };
  /** What a token shows as: what the sheet sets, if it sets it, else what the page has. */
  const resolved = (token: string, fallback: Oklch): Oklch => {
    const own = declared(edit.rules, sel, token)?.value;
    return (own === undefined ? null : edit.resolve(own)) ?? edit.resolve(props.current(token)) ?? fallback;
  };
  const grey: Oklch = { l: 0.6, c: 0, h: 0, alpha: 1 };
  const preset = () => PRESETS.find((p) => same(p.settings, theme()));
  const backdrop = (): Backdrop => theme().backdrop ?? { kind: "plain" };
  const radius = () => theme().radius ?? (parseFloat(props.current("--radius")) || 10);
  const presetOptions: Option<string>[] = PRESETS.map((p) => ({ key: p.name, label: p.name, preview: <Sample settings={p.settings} label={p.name} /> }));
  const colourField = (key: "accent" | "base", token: string, label: string) => (
    <ColourField
      name={key}
      label={label}
      value={theme()[key]}
      resolved={resolved(token, grey)}
      swatches={edit.swatches}
      against={null}
      pickFromPage={edit.pickFromPage}
      dropped={droppedAt(edit, sel, token)}
      onChange={(css) => { write({ [key]: css }, `theme:${key}`); }}
      onEnd={edit.end}
      onReset={() => { choose({ [key]: null }); }}
    />
  );
  const gradient = () => {
    const b = backdrop();
    return b.kind === "gradient" ? b : null;
  };
  const pattern = () => {
    const b = backdrop();
    return b.kind === "pattern" ? b : null;
  };
  const custom = () => {
    const b = backdrop();
    return b.kind === "custom" ? b : null;
  };

  return (
    <div class="look-theme">
      <section class="look-section" aria-labelledby="look-presets-h">
        <h3 id="look-presets-h">Presets</h3>
        <Choice<string> label="Presets" look="gallery" columns={2} options={presetOptions} value={preset()?.name ?? null} onChange={(name) => { const p = PRESETS.find((x) => x.name === name); if (p) choose(p.settings); }} name="presets" />
      </section>

      <section class="look-section" aria-labelledby="look-colour-h">
        <h3 id="look-colour-h">Colour</h3>
        {colourField("accent", "--accent", "Accent")}
        {colourField("base", "--base", "Base")}
        <Choice label="Light or dark" name="scheme" value={theme().scheme} onChange={(k) => { choose({ scheme: k }); }} options={SCHEMES.map((s) => ({ key: s.key, label: s.label }))} />
      </section>

      <section class="look-section" aria-labelledby="look-shape-h">
        <h3 id="look-shape-h">Shape</h3>
        <span class="look-label">Density</span>
        <Choice
          label="Density"
          name="density"
          look="gallery"
          columns={3}
          value={theme().density}
          onChange={(k) => { choose({ density: k }); }}
          options={DENSITIES.map((d) => ({ key: d.key, label: d.label, preview: <span class="look-density" style={{ "--d": String(d.key) }}><i /><i /><i /><b>{d.label}</b></span> }))}
        />
        <Slider label="Corners" name="radius" value={radius()} min={0} max={28} step={1} text={(n) => `${String(n)}px`} onChange={(n) => { write({ radius: n }, "theme:radius"); }} onEnd={edit.end} />
      </section>

      <section class="look-section" aria-labelledby="look-type-h">
        <h3 id="look-type-h">Fonts</h3>
        <Choice
          label="Font pairing"
          name="fonts"
          look="gallery"
          columns={3}
          value={theme().fonts}
          onChange={(k) => { choose({ fonts: k }); }}
          options={FONT_PAIRS.map((f) => ({
            key: f.key,
            label: f.label,
            preview: (
              <span class="look-font" style={{ "--heading": f.heading, "--body": f.body }}>
                <b>Aa</b>
                <span>{f.label}</span>
              </span>
            ),
          }))}
        />
        <Show when={theme().fonts === "custom"}>
          <p class="look-note">Set in the CSS: {declared(edit.rules, sel, "--font")?.value}</p>
        </Show>
      </section>

      <section class="look-section" aria-labelledby="look-bg-h">
        <h3 id="look-bg-h">Background</h3>
        <Choice
          label="Background"
          name="backdrop"
          value={backdrop().kind === "custom" ? null : backdrop().kind}
          onChange={(k) => {
            choose({
              backdrop:
                k === "plain"
                  ? null
                  : k === "gradient"
                    ? { kind: "gradient", angle: 160, from: "var(--bg)", to: "color-mix(in oklch, var(--accent) 22%, var(--bg))" }
                    : { kind: "pattern", pattern: "dots", ink: DEFAULT_INK, size: 18 },
            });
          }}
          options={[
            { key: "plain", label: "Colour" },
            { key: "gradient", label: "Gradient" },
            { key: "pattern", label: "Pattern" },
          ]}
        />
        <Show when={droppedAt(edit, sel, "--backdrop")}>{(d) => <p class="look-dropped" role="note">Not applied: {d()}</p>}</Show>
        <Switch>
          <Match when={custom()}>{(b) => <p class="look-note">Written in the CSS: {b().css}</p>}</Match>
          <Match when={gradient()}>
            {(b) => (
              <div class="look-row">
                <ColourField name="gradient-from" label="From" value={b().from} resolved={edit.resolve(b().from) ?? grey} swatches={edit.swatches} against={null} pickFromPage={edit.pickFromPage} onChange={(css) => { write({ backdrop: { ...b(), from: css } }, "theme:gradient-from"); }} onEnd={edit.end} />
                <ColourField name="gradient-to" label="To" value={b().to} resolved={edit.resolve(b().to) ?? grey} swatches={edit.swatches} against={null} pickFromPage={edit.pickFromPage} onChange={(css) => { write({ backdrop: { ...b(), to: css } }, "theme:gradient-to"); }} onEnd={edit.end} />
                <Slider label="Direction" name="angle" value={b().angle} min={0} max={360} step={5} text={(n) => `${String(n)}°`} onChange={(n) => { write({ backdrop: { ...b(), angle: n } }, "theme:angle"); }} onEnd={edit.end} />
              </div>
            )}
          </Match>
          <Match when={pattern()}>
            {(b) => (
              <div class="look-row">
                <Choice<PatternName>
                  label="Pattern"
                  name="pattern"
                  look="gallery"
                  columns={4}
                  value={b().pattern}
                  onChange={(k) => { choose({ backdrop: { ...b(), pattern: k } }); }}
                  options={PATTERN_NAMES.map((n) => ({ key: n, label: n, preview: <span class="look-pattern" style={{ background: backdropCss({ kind: "pattern", pattern: n, ink: "color-mix(in oklch, currentColor 35%, transparent)", size: 10 }) ?? "" }} /> }))}
                />
                <ColourField name="ink" label="Ink" value={b().ink} resolved={edit.resolve(b().ink) ?? grey} swatches={edit.swatches} against={null} pickFromPage={edit.pickFromPage} onChange={(css) => { write({ backdrop: { ...b(), ink: css } }, "theme:ink"); }} onEnd={edit.end} />
                <Slider label="Size" name="pattern-size" value={b().size} min={6} max={64} step={1} text={(n) => `${String(n)}px`} onChange={(n) => { write({ backdrop: { ...b(), size: n } }, "theme:size"); }} onEnd={edit.end} />
              </div>
            )}
          </Match>
        </Switch>
      </section>

      <section class="look-section" aria-labelledby="look-motion-h">
        <h3 id="look-motion-h">Motion</h3>
        <Choice
          label="Motion"
          name="motion"
          look="gallery"
          columns={4}
          value={theme().motion}
          onChange={(k) => { choose({ motion: k }); }}
          options={MOTIONS.map((m) => ({ key: m.key, label: m.label, preview: <span class="look-motion" style={{ "--m": String(m.key) }}><i /><b>{m.label}</b></span> }))}
        />
        <p class="look-note">People who ask their device for less motion get none, whatever is chosen here.</p>
      </section>

      <details class="look-section look-every-token">
        <summary>Every token</summary>
        <For each={TOKENS.filter((t) => t.kind === "color" && !t.input)}>
          {(t) => (
            <ColourField
              name={t.name}
              label={t.label}
              value={declared(edit.rules, sel, t.name)?.value ?? null}
              resolved={resolved(t.name, grey)}
              swatches={edit.swatches}
              against={null}
              pickFromPage={edit.pickFromPage}
              dropped={droppedAt(edit, sel, t.name)}
              onChange={(css) => { edit.set(sel, t.name, css, `token:${t.name}`); }}
              onEnd={edit.end}
              onReset={() => { edit.set(sel, t.name, null); edit.end(); }}
            />
          )}
        </For>
      </details>
    </div>
  );
}
