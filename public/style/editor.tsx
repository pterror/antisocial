/**
 * The style editor: pick anything in the live space and change how it looks, change the tokens
 * everything is drawn with, or write the stylesheet itself; all three are one text. Visual edits are
 * changes to the source view's text, made as its own edits, so they show in the source at once and
 * undo with it. The space is drawn with exactly what others will see (the sanitised sheet) while
 * editing. Saving is automatic, a moment after the last change.
 *
 * Picking selects a hook (an element's first class), never one element: changing a byline changes
 * every byline in the space, and the outline shows every element it reaches.
 */
import type { JSX } from "preact";
import type { EditorView } from "@codemirror/view";
import { viewUpdates } from "@pterror/interact-editor";
import { useEffect, useLayoutEffect, useMemo, useState } from "preact/hooks";
import { sanitise } from "../../src/owner-css.ts";
import { Editor, type EditorCommands } from "../text/editor.tsx";
import { declared, removeDeclaration, ruleAt, rulesOf, setDeclaration, tokensOf, type Change } from "./model.ts";
import { TOKENS } from "./tokens.ts";

type Control = { k: "color" } | { k: "length"; step: number } | { k: "number"; step: number } | { k: "choice"; options: string[] } | { k: "text" };

const GROUPS: readonly { name: string; props: readonly (readonly [string, Control])[] }[] = [
  { name: "Colour", props: [["color", { k: "color" }], ["background-color", { k: "color" }]] },
  {
    name: "Type",
    props: [
      ["font-family", { k: "text" }],
      ["font-size", { k: "length", step: 1 }],
      ["font-weight", { k: "choice", options: ["300", "400", "500", "600", "700", "800"] }],
      ["line-height", { k: "number", step: 0.05 }],
      ["letter-spacing", { k: "length", step: 0.5 }],
      ["text-transform", { k: "choice", options: ["none", "uppercase", "lowercase", "capitalize"] }],
    ],
  },
  { name: "Spacing", props: [["padding", { k: "length", step: 1 }], ["margin", { k: "length", step: 1 }], ["gap", { k: "length", step: 1 }]] },
  {
    name: "Border",
    props: [
      ["border-width", { k: "length", step: 1 }],
      ["border-style", { k: "choice", options: ["none", "solid", "dashed", "dotted", "double"] }],
      ["border-color", { k: "color" }],
      ["border-radius", { k: "length", step: 1 }],
    ],
  },
  {
    name: "Layout",
    props: [
      ["display", { k: "choice", options: ["block", "inline", "inline-block", "flex", "grid", "none"] }],
      ["flex-direction", { k: "choice", options: ["row", "column"] }],
      ["align-items", { k: "choice", options: ["stretch", "start", "center", "end"] }],
      ["justify-content", { k: "choice", options: ["start", "center", "end", "space-between"] }],
    ],
  },
  { name: "Effects", props: [["opacity", { k: "number", step: 0.05 }], ["box-shadow", { k: "text" }], ["background", { k: "text" }]] },
];

/** The hook a picked element is styled by: its own first class, or its nearest ancestor's within the space. */
function hookOf(el: Element | null): string | null {
  for (let at = el; at !== null; at = at.parentElement) {
    const first = at.classList[0];
    if (first !== undefined && !first.startsWith("cm-")) return `.${first}`;
  }
  return null;
}

/** The hooks from the space down to an element, for widening a pick. */
function trail(el: Element | null): string[] {
  const out: string[] = [];
  for (let at = el; at !== null; at = at.parentElement) {
    const h = hookOf(at);
    if (h !== null && at.classList[0] !== undefined && !out.includes(h)) out.unshift(h);
    if (at.classList.contains("space")) break;
  }
  return out;
}

const NUMBER = /^(-?\d*\.?\d+)([a-z%]*)$/i;

function toHex(css: string): string {
  const m = /^rgba?\((\d+),\s*(\d+),\s*(\d+)/.exec(css);
  if (!m) return /^#[0-9a-f]{6}$/i.test(css) ? css : "#000000";
  return `#${[m[1], m[2], m[3]].map((n) => Number(n).toString(16).padStart(2, "0")).join("")}`;
}

interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

const boxOf = (el: Element): Box => {
  const r = el.getBoundingClientRect();
  return { x: r.left, y: r.top, w: r.width, h: r.height };
};

export interface StyleEditorProps {
  commands: EditorCommands;
  /** Draws an icon by meaning; with a label it stands alone. */
  icon: (meaning: string, label?: string) => JSX.Element;
  root: ShadowRoot;
  initial: string;
  /** Draws `css` as the edited stylesheet, live; `null` when editing ends. */
  preview: (css: string | null) => void;
  /** Whether the text goes through the owner stylesheet policy, whose drops are listed under the source. */
  policed: boolean;
  title: string;
  onSave: (css: string) => Promise<boolean>;
  onClose: () => void;
}

export function StyleEditor(props: StyleEditorProps) {
  const [text, setText] = useState(props.initial);
  const [view, setView] = useState<EditorView | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [hover, setHover] = useState<{ hook: string; box: Box } | null>(null);
  const [picking, setPicking] = useState(true);
  const [path, setPath] = useState<string[]>([]);
  const [saved, setSaved] = useState<"saved" | "saving" | "unsaved" | "failed">("saved");
  const [boxes, setBoxes] = useState<Box[]>([]);
  const rules = useMemo(() => rulesOf(text), [text]);
  const dropped = useMemo(() => (props.policed ? sanitise(text).dropped : []), [text, props.policed]);

  // What's written is drawn as it's written, through the same path that draws it once saved.
  useLayoutEffect(() => {
    props.preview(text);
  }, [text]);
  useEffect(
    () => () => {
      props.preview(null);
    },
    [],
  );

  useEffect(() => {
    if (text === props.initial && saved === "saved") return;
    setSaved("unsaved");
    const t = setTimeout(() => {
      setSaved("saving");
      void props.onSave(text).then((ok) => { setSaved(ok ? "saved" : "failed"); });
    }, 700);
    return () => {
      clearTimeout(t);
    };
  }, [text]);

  // Picking: hover outlines what a click would choose; a click chooses it instead of doing what it would do.
  useEffect(() => {
    if (!picking) return;
    const r = props.root;
    const target = (e: Event) => {
      const t = e.composedPath()[0];
      return t instanceof Element ? t : null;
    };
    const move = (e: Event) => {
      const el = target(e);
      const hook = hookOf(el);
      const at = el?.closest(hook ?? "*");
      setHover(hook !== null && at ? { hook, box: boxOf(at) } : null);
    };
    const click = (e: Event) => {
      const el = target(e);
      const hook = hookOf(el);
      if (hook === null) return;
      e.preventDefault();
      e.stopPropagation();
      setSelected(hook);
      setPath(trail(el));
    };
    const leave = () => { setHover(null); };
    r.addEventListener("pointermove", move);
    r.addEventListener("click", click, true);
    r.host.addEventListener("pointerleave", leave);
    return () => {
      r.removeEventListener("pointermove", move);
      r.removeEventListener("click", click, true);
      r.host.removeEventListener("pointerleave", leave);
      setHover(null);
    };
  }, [picking, props.root]);

  // Every element the selected hook reaches, outlined, kept in place as the page moves under it.
  useEffect(() => {
    if (selected === null) {
      setBoxes([]);
      return;
    }
    let frame = 0;
    const tick = () => {
      let found: Element[] = [];
      try {
        found = [...props.root.querySelectorAll(selected)];
      } catch {
        found = [];
      }
      setBoxes(found.slice(0, 200).map(boxOf));
      frame = requestAnimationFrame(tick);
    };
    tick();
    return () => {
      cancelAnimationFrame(frame);
    };
  }, [selected, props.root]);

  // The source view's cursor chooses the rule it's in, so writing a rule shows what it reaches.
  useEffect(() => {
    if (view === null) return;
    return viewUpdates(view, (u) => {
      if (!u.selectionSet || !u.transactions.some((t) => t.isUserEvent("select"))) return;
      const rule = ruleAt(rulesOf(u.state.doc.toString()), u.state.selection.main.head);
      if (rule) setSelected(rule.selector);
    });
  }, [view]);

  const apply = (change: Change | null) => {
    if (change === null) return;
    if (view !== null) view.dispatch({ changes: change, userEvent: "input.style" });
    else setText((t) => t.slice(0, change.from) + change.insert + t.slice(change.to));
  };
  const set = (selector: string, property: string, value: string) => {
    apply(value.trim() === "" ? removeDeclaration(view?.state.doc.toString() ?? text, selector, property) : setDeclaration(view?.state.doc.toString() ?? text, selector, property, value.trim()));
  };

  const sample = (): Element | null => {
    if (selected === null) return null;
    try {
      return props.root.querySelector(selected);
    } catch {
      return null;
    }
  };
  const computed = (property: string): string => {
    const el = sample();
    return el === null ? "" : getComputedStyle(el).getPropertyValue(property).trim();
  };
  const host = props.root.host;
  const tokenValue = (name: string) => declared(rules, ":host", name)?.value ?? getComputedStyle(host).getPropertyValue(name).trim();
  const colourTokens = TOKENS.filter((t) => t.kind === "color");

  return (
    <aside class="tool-panel style-editor" aria-label={`Style editor: ${props.title}`} data-state={saved}>
      <header class="tool-panel-head">
        <h2>{props.title}</h2>
        <output class="style-status" data-state={saved}>
          {saved === "saved" ? "Saved" : saved === "saving" ? "Saving…" : saved === "failed" ? "Not saved" : "Editing"}
        </output>
        <button type="button" class="style-pick" aria-pressed={picking} onClick={() => { setPicking(!picking); }}>
          Pick
        </button>
        <button type="button" class="close" onClick={props.onClose}>
          {props.icon("close", "Close style editor")}
        </button>
      </header>

      <section class="style-section style-tokens" aria-labelledby="style-tokens-h">
        <h3 id="style-tokens-h">Tokens</h3>
        <ul class="token-list">
          {TOKENS.map((t) => {
            const own = declared(rules, ":host", t.name);
            return (
              <li key={t.name} class="token" data-kind={t.kind} data-state={own ? "set" : "inherited"}>
                <label>
                  {t.kind === "color" ? (
                    <input type="color" class="token-swatch" aria-label={t.label} value={toHex(colourOf(props.root, tokenValue(t.name)))} onInput={(e) => { set(":host", t.name, e.currentTarget.value); }} />
                  ) : null}
                  <span class="token-name">{t.label}</span>
                </label>
                {t.kind !== "color" && <Field label={t.label} value={own?.value ?? ""} placeholder={tokenValue(t.name)} control={t.kind === "length" ? { k: "length", step: 1 } : { k: "text" }} onChange={(v) => { set(":host", t.name, v); }} />}
                {own && <button type="button" class="reset" onClick={() => { set(":host", t.name, ""); }}>{props.icon("reset", `Reset ${t.label}`)}</button>}
              </li>
            );
          })}
          {tokensOf(rules, ":host")
            .filter((d) => !TOKENS.some((t) => t.name === d.property))
            .map((d) => (
              <li key={d.property} class="token" data-state="set">
                <span class="token-name">{d.property}</span>
                <Field label={d.property} value={d.value} placeholder="" control={{ k: "text" }} onChange={(v) => { set(":host", d.property, v); }} />
              </li>
            ))}
        </ul>
      </section>

      <section class="style-section style-element" aria-labelledby="style-element-h" data-state={selected === null ? "empty" : "chosen"}>
        <h3 id="style-element-h">{selected ?? "Element"}</h3>
        {path.length > 1 && (
          <nav class="style-path" aria-label="Wider">
            <ol>
              {path.map((h) => (
                <li key={h}>
                  <button type="button" aria-current={h === selected ? "true" : undefined} onClick={() => { setSelected(h); }}>
                    {h}
                  </button>
                </li>
              ))}
            </ol>
          </nav>
        )}
        {selected !== null && <p class="style-reach">{boxes.length === 1 ? "1 element" : `${String(boxes.length)} elements`}</p>}
        {selected !== null &&
          GROUPS.map((g) => (
            <fieldset key={g.name} class="style-group">
              <legend>{g.name}</legend>
              {g.props.map(([property, control]) => {
                const own = declared(rules, selected, property);
                return (
                  <div key={property} class="style-prop" data-property={property} data-state={own ? "set" : "inherited"}>
                    <Field label={property} value={own?.value ?? ""} placeholder={computed(property)} control={control} onChange={(v) => { set(selected, property, v); }} />
                    {control.k === "color" && (
                      <span class="style-token-swatches" role="group" aria-label={`${property} from a token`}>
                        {colourTokens.map((t) => (
                          <button key={t.name} type="button" class="token-chip" style={{ "--chip": tokenValue(t.name) }} aria-label={t.label} aria-pressed={own?.value === `var(${t.name})`} onClick={() => { set(selected, property, `var(${t.name})`); }} />
                        ))}
                      </span>
                    )}
                    {own && <button type="button" class="reset" onClick={() => { set(selected, property, ""); }}>{props.icon("reset", `Reset ${property}`)}</button>}
                  </div>
                );
              })}
            </fieldset>
          ))}
      </section>

      <section class="style-section style-source" aria-labelledby="style-source-h">
        <h3 id="style-source-h">Source</h3>
        <Editor name="style-source" commands={props.commands} language="css" label="Stylesheet" placeholder=":host { --accent: tomato; }" value={text} onChange={setText} onView={setView} />
        {dropped.length > 0 && (
          <ul class="style-dropped" aria-label="Not applied">
            {dropped.map((d) => (
              <li key={`${String(d.from)}-${String(d.to)}`}>
                <button type="button" onClick={() => { view?.dispatch({ selection: { anchor: d.from, head: d.to }, scrollIntoView: true }); view?.focus(); }}>
                  <code>{text.slice(d.from, d.to).trim().slice(0, 48)}</code> {d.reason}
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>

      <div class="pick-layer" aria-hidden="true">
        {boxes.map((b, i) => (
          <span key={i} class="pick-box" data-state="selected" style={{ left: `${String(b.x)}px`, top: `${String(b.y)}px`, width: `${String(b.w)}px`, height: `${String(b.h)}px` }} />
        ))}
        {hover !== null && (
          <span class="pick-box" data-state="hover" style={{ left: `${String(hover.box.x)}px`, top: `${String(hover.box.y)}px`, width: `${String(hover.box.w)}px`, height: `${String(hover.box.h)}px` }}>
            <span class="pick-label">{hover.hook}</span>
          </span>
        )}
      </div>
    </aside>
  );
}

/** A token's value as a colour the colour input can show, resolved by the browser inside the space. */
function colourOf(root: ShadowRoot, value: string): string {
  const probe = document.createElement("span");
  probe.style.color = value;
  root.appendChild(probe);
  const c = getComputedStyle(probe).color;
  probe.remove();
  return c;
}

/**
 * One property's value. Empty means the selector doesn't set it, and the placeholder shows what the
 * page has now. Numbers scrub by dragging the label and step with the arrow keys (Shift ×10, Alt ÷10),
 * keeping their unit.
 */
function Field(props: { label: string; value: string; placeholder: string; control: Control; onChange: (v: string) => void }) {
  const { control } = props;
  const [draft, setDraft] = useState(props.value);
  useEffect(() => { setDraft(props.value); }, [props.value]);
  const commit = (v: string) => {
    setDraft(v);
    props.onChange(v);
  };
  const stepped = (by: number) => {
    const m = NUMBER.exec(draft || props.placeholder);
    if (!m || (control.k !== "length" && control.k !== "number")) return;
    const unit = m[2] ?? "";
    const n = Math.round((Number(m[1]) + by * control.step) * 100) / 100;
    commit(`${String(n)}${unit === "" && control.k === "length" && n !== 0 ? "px" : unit}`);
  };
  const scrub = (e: PointerEvent) => {
    if (control.k !== "length" && control.k !== "number") return;
    const start = e.clientX;
    const from = NUMBER.exec(draft || props.placeholder);
    if (!from) return;
    const el = e.currentTarget as HTMLElement;
    el.setPointerCapture(e.pointerId);
    const unit = from[2] === "" && control.k === "length" ? "px" : (from[2] ?? "");
    const move = (m: PointerEvent) => {
      const n = Math.round((Number(from[1]) + Math.round((m.clientX - start) / 2) * control.step) * 100) / 100;
      commit(`${String(n)}${unit}`);
    };
    const up = () => {
      el.removeEventListener("pointermove", move);
      el.removeEventListener("pointerup", up);
    };
    el.addEventListener("pointermove", move);
    el.addEventListener("pointerup", up);
  };
  const scrubs = control.k === "length" || control.k === "number";
  return (
    <span class="field" data-control={control.k}>
      <span class="field-label" data-scrub={scrubs ? "" : undefined} onPointerDown={scrubs ? scrub : undefined}>
        {props.label}
      </span>
      {control.k === "color" && <input type="color" class="field-swatch" aria-label={`${props.label} colour`} value={toHex(draft || props.placeholder)} onInput={(e) => { commit(e.currentTarget.value); }} />}
      {control.k === "choice" ? (
        <select class="field-input" aria-label={props.label} value={draft} onChange={(e) => { commit(e.currentTarget.value); }}>
          <option value="">{props.placeholder === "" ? "—" : props.placeholder}</option>
          {control.options.map((o) => (
            <option key={o} value={o}>
              {o}
            </option>
          ))}
        </select>
      ) : (
        <input
          class="field-input"
          aria-label={props.label}
          value={draft}
          placeholder={props.placeholder}
          spellcheck={false}
          onInput={(e) => { commit(e.currentTarget.value); }}
          onKeyDown={(e) => {
            if (e.key !== "ArrowUp" && e.key !== "ArrowDown") return;
            e.preventDefault();
            stepped((e.key === "ArrowUp" ? 1 : -1) * (e.shiftKey ? 10 : e.altKey ? 0.1 : 1));
          }}
        />
      )}
    </span>
  );
}
