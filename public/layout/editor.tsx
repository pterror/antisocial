/**
 * The layout editor: what a space is made of, arranged on the live space. Every region and placed
 * module is outlined and named on the page; a press selects one, a drag moves a module within its
 * region or to another, the panel beside the space edits the selected one's options or the region's
 * shape, adds a module from a searchable list (previewed in place while it's pointed at), and removes
 * things. Every change is a new composition drawn at once; undo and redo walk those. Nothing is kept
 * until it's saved, for everyone or for the viewer alone.
 *
 * The space is drawn with its regions and entries marked by path (`data-path`, `data-entry`); the
 * editor finds them in the space's shadow root and draws its outlines over the page, outside the
 * space's frame, where no stylesheet of the space's can reach them.
 */
import { createEffect, createMemo, createSignal, For, Match, onCleanup, Show, Switch, untrack } from "solid-js";
import { Portal } from "solid-js/web";
import type { Json } from "../../client/protocol.ts";
import { isRegion, type Composition, type Direction, type Entry, type Node } from "../../ui/composition.ts";
import type { IconFn } from "../icons/icons.tsx";
import { Failed, useFailure, type Answered } from "../failure.tsx";
import type { Described } from "../space/options.ts";
import type { Field } from "../space/options.ts";
import { insert, move, newEntry, newRegion, nodeAt, parsePath, pathText, remove, samePath, setOptions, setRegion, walk, type Path, type TreeName } from "./tree.ts";

/** What's wrong with a layout, and with which part of it, where that's known. */
export interface Problem {
  entry: Entry | null;
  message: string;
}

export type Mode = "everyone" | "mine";

export interface LayoutEditorProps {
  /** The space's shadow root, where its marked regions and entries are found. */
  root: ShadowRoot;
  initial: Composition;
  /** Every problem with a composition, each with the entry it's about where it's about one. */
  check: (c: Composition) => readonly Problem[];
  catalog: Readonly<Record<string, Described>>;
  /** Where it can be saved: for everyone (the space's own composition), for the viewer alone, or both. */
  modes: readonly Mode[];
  title: string;
  /** Draws `c` in the space now; null when editing ends. */
  preview: (c: Composition | null) => void;
  save: (mode: Mode, c: Composition) => Promise<Answered>;
  /** Drops the viewer's own composition, where they have one. */
  reset: (() => Promise<Answered>) | null;
  icon: IconFn;
  onClose: () => void;
}

interface Box {
  path: Path;
  text: string;
  kind: "region" | "entry";
  name: string;
  dir: Direction | null;
  x: number;
  y: number;
  w: number;
  h: number;
}

interface Drop {
  region: Path;
  index: number;
  bar: { x: number; y: number; w: number; h: number };
}

const placesIn = (d: Described | undefined, tree: TreeName) => d === undefined || d.places === "either" || (d.places === "layout") === (tree === "layout");

/** A new part, told from the others however the tree changes afterwards. */
const keyed = <N extends Node>(n: N): N => ({ ...n, key: crypto.getRandomValues(new Uint32Array(2)).join("-") });

const area = (b: Box) => b.w * b.h;
const inside = (b: Box, x: number, y: number) => x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h;
const parentText = (p: Path) => pathText({ tree: p.tree, at: p.at.slice(0, -1) });

/** Every marked region and entry drawn in the space, with its box on the page. An entry drawn inside each item has a box per item. */
function measure(root: ShadowRoot): Box[] {
  const out: Box[] = [];
  for (const el of root.querySelectorAll<HTMLElement>("[data-path], [data-entry]")) {
    const text = el.dataset.path ?? el.dataset.entry ?? "";
    const path = parsePath(text);
    if (path === null) continue;
    const kind = el.dataset.path !== undefined ? "region" : "entry";
    const rects = el.classList.contains("layout-entry") ? [...el.children].map((c) => c.getBoundingClientRect()) : [el.getBoundingClientRect()];
    const drawn = rects.filter((r) => r.width > 0 && r.height > 0);
    if (drawn.length === 0) continue;
    const x = Math.min(...drawn.map((r) => r.left));
    const y = Math.min(...drawn.map((r) => r.top));
    const w = Math.max(...drawn.map((r) => r.right)) - x;
    const h = Math.max(...drawn.map((r) => r.bottom)) - y;
    const dir = el.dataset.dir;
    out.push({ path, text, kind, name: kind === "region" ? (el.dataset.region ?? "") : (el.dataset.module ?? ""), dir: dir === "row" || dir === "column" || dir === "stack" || dir === "tabs" ? dir : null, x, y, w, h });
  }
  return out;
}

/** Where a module dropped at (x, y) goes: the smallest region under the point it may go in, and the place among that region's children nearest the point. */
function dropAt(boxes: readonly Box[], x: number, y: number, dragged: Path, allowed: (tree: TreeName) => boolean): Drop | null {
  const draggedText = pathText(dragged);
  const regions = boxes.filter((b) => b.kind === "region" && inside(b, x, y) && allowed(b.path.tree) && !b.text.startsWith(`${draggedText}/`) && b.text !== draggedText);
  const region = regions.sort((a, b) => area(a) - area(b))[0];
  if (region === undefined) return null;
  const row = region.dir === "row";
  const children = boxes
    .filter((b) => parentText(b.path) === region.text && b.text !== draggedText && b.x >= region.x - 1 && b.y >= region.y - 1 && b.x + b.w <= region.x + region.w + 1 && b.y + b.h <= region.y + region.h + 1)
    .sort((a, b) => (row ? a.x - b.x : a.y - b.y));
  const before = children.find((c) => (row ? x < c.x + c.w / 2 : y < c.y + c.h / 2));
  const last = children[children.length - 1];
  const index = before !== undefined ? (before.path.at[before.path.at.length - 1] ?? 0) : last !== undefined ? (last.path.at[last.path.at.length - 1] ?? 0) + 1 : 0;
  const edge = before ?? last;
  const bar =
    edge === undefined
      ? { x: region.x + 4, y: region.y + 4, w: row ? 3 : region.w - 8, h: row ? region.h - 8 : 3 }
      : row
        ? { x: before !== undefined ? before.x - 3 : edge.x + edge.w + 1, y: edge.y, w: 3, h: edge.h }
        : { x: edge.x, y: before !== undefined ? before.y - 3 : edge.y + edge.h + 1, w: edge.w, h: 3 };
  return { region: region.path, index, bar };
}

interface Dragging {
  from: Path;
  start: { x: number; y: number };
  moved: boolean;
  drop: Drop | null;
}

export function LayoutEditor(props: LayoutEditorProps) {
  const { catalog, icon } = props;
  const [history, setHistory] = createSignal<{ past: Composition[]; now: Composition; future: Composition[] }>({ past: [], now: untrack(() => props.initial), future: [] });
  const [selected, setSelected] = createSignal<Path | null>(null);
  const [hover, setHover] = createSignal<string | null>(null);
  const [picking, setPicking] = createSignal<{ region: Path; index: number } | null>(null);
  const [previewing, setPreviewing] = createSignal<Composition | null>(null);
  const [boxes, setBoxes] = createSignal<Box[]>([]);
  let drag: Dragging | null = null;
  const [dragShown, setDragShown] = createSignal<Dragging | null>(null);
  const setDrag = (d: Dragging | null) => {
    drag = d;
    setDragShown(d);
  };
  const [mode, setMode] = createSignal<Mode>(untrack(() => props.modes[0]) ?? "mine");
  const [status, setStatus] = createSignal("");
  const saving = useFailure();
  const now = () => history().now;
  const problems = createMemo(() => props.check(now()));

  const change = (next: Composition) => {
    const h = history();
    if (next === h.now) return;
    setHistory({ past: [...h.past, h.now], now: next, future: [] });
    setStatus("");
    saving.clear();
  };
  const undo = () => {
    const h = history();
    const prev = h.past[h.past.length - 1];
    if (prev === undefined) return;
    setHistory({ past: h.past.slice(0, -1), now: prev, future: [h.now, ...h.future] });
  };
  const redo = () => {
    const h = history();
    const [next, ...rest] = h.future;
    if (next === undefined) return;
    setHistory({ past: [...h.past, h.now], now: next, future: rest });
  };

  createEffect(() => {
    props.preview(previewing() ?? now());
  });
  onCleanup(() => { props.preview(null); });

  // The space's boxes move with scrolling, layout and every change; they're measured again each frame the editor is open.
  createEffect(() => {
    const root = props.root;
    let frame = 0;
    let last = "";
    const tick = () => {
      const next = measure(root);
      const key = JSON.stringify(next);
      if (key !== last) {
        last = key;
        setBoxes(next);
      }
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    onCleanup(() => { cancelAnimationFrame(frame); });
  });

  const allowedFor = (p: Path) => {
    const n = nodeAt(now(), p);
    const d = n !== null && !isRegion(n) ? catalog[n.module] : undefined;
    return (tree: TreeName) => (n !== null && isRegion(n) ? tree === p.tree : placesIn(d, tree));
  };

  // Presses inside the space pick and drag; nothing reaches the space's own controls while the editor is open.
  createEffect(() => {
    const host = props.root.host;
    const inSpace = (e: Event) => e.composedPath().includes(host);
    const hit = (x: number, y: number, kind?: Box["kind"]) => boxes().filter((b) => inside(b, x, y) && (kind === undefined || b.kind === kind)).sort((a, b) => area(a) - area(b))[0];
    const down = (e: PointerEvent) => {
      if (!inSpace(e) || e.button !== 0) return;
      e.preventDefault();
      e.stopPropagation();
      const b = hit(e.clientX, e.clientY, "entry") ?? hit(e.clientX, e.clientY);
      if (b === undefined) return;
      setSelected(b.path);
      if (b.kind === "entry") setDrag({ from: b.path, start: { x: e.clientX, y: e.clientY }, moved: false, drop: null });
    };
    const block = (e: Event) => {
      if (!inSpace(e)) return;
      e.preventDefault();
      e.stopPropagation();
    };
    window.addEventListener("pointerdown", down, true);
    window.addEventListener("click", block, true);
    window.addEventListener("dblclick", block, true);
    window.addEventListener("contextmenu", block, true);
    onCleanup(() => {
      window.removeEventListener("pointerdown", down, true);
      window.removeEventListener("click", block, true);
      window.removeEventListener("dblclick", block, true);
      window.removeEventListener("contextmenu", block, true);
    });
  });

  const moveFn = (e: PointerEvent) => {
    const under = boxes().filter((b) => inside(b, e.clientX, e.clientY)).sort((a, b) => area(a) - area(b))[0];
    setHover(under?.text ?? null);
    if (drag === null) return;
    const moved = drag.moved || Math.hypot(e.clientX - drag.start.x, e.clientY - drag.start.y) > 4;
    setDrag({ ...drag, moved, drop: moved ? dropAt(boxes(), e.clientX, e.clientY, drag.from, allowedFor(drag.from)) : null });
  };
  const up = () => {
    const d = drag;
    if (d === null) return;
    setDrag(null);
    if (!d.moved || d.drop === null) return;
    change(move(now(), d.from, d.drop.region, d.drop.index));
    setSelected(null);
  };
  const key = (e: KeyboardEvent) => {
    const t = e.composedPath()[0];
    if (t instanceof HTMLElement && (t.isContentEditable || t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "SELECT")) return;
    const mod = e.ctrlKey || e.metaKey;
    const sel = selected();
    if (mod && e.key.toLowerCase() === "z") {
      e.preventDefault();
      if (e.shiftKey) redo();
      else undo();
    } else if (mod && e.key.toLowerCase() === "y") {
      e.preventDefault();
      redo();
    } else if ((e.key === "Delete" || e.key === "Backspace") && sel !== null && sel.at.length > 0) {
      e.preventDefault();
      change(remove(now(), sel));
      setSelected(null);
    }
  };
  window.addEventListener("pointermove", moveFn, true);
  window.addEventListener("pointerup", up, true);
  window.addEventListener("keydown", key, true);
  onCleanup(() => {
    window.removeEventListener("pointermove", moveFn, true);
    window.removeEventListener("pointerup", up, true);
    window.removeEventListener("keydown", key, true);
  });

  const problemFor = (n: Node) => problems().filter((p) => p.entry === n);
  const problemPaths = createMemo(() => {
    const out = new Set<string>();
    for (const tree of ["layout", "item"] as const) for (const w of walk(now(), tree)) if (!isRegion(w.node) && problemFor(w.node).length > 0) out.add(pathText(w.path));
    return out;
  });
  const selectedText = () => {
    const s = selected();
    return s === null ? null : pathText(s);
  };
  const dragging = (p: Path) => {
    const d = dragShown();
    return d !== null && d.moved && samePath(d.from, p);
  };
  const nameOf = (b: Box) => (b.kind === "region" ? b.name : (catalog[b.name]?.label ?? b.name));
  /** The boxes, each with whether it's the first of its path, which alone is labelled. */
  const labelledBoxes = createMemo(() => {
    const seen = new Set<string>();
    return boxes().map((b) => {
      const first = !seen.has(b.text);
      seen.add(b.text);
      return { b, first };
    });
  });

  const selectedNode = createMemo(() => {
    const s = selected();
    if (s === null) return null;
    const node = nodeAt(now(), s);
    return node === null ? null : { path: s, node };
  });
  const save = async (m: Mode) => {
    setStatus("Saving…");
    const out = await saving.attempt(props.save(m, now()));
    setStatus(out.ok ? (m === "everyone" ? "Published for everyone" : "Saved for you") : "Couldn't save");
  };

  return (
    <aside class="tool-panel layout-editor" aria-label="Layout">
      <Portal mount={document.body}>
        <div class="layout-overlay" aria-hidden="true">
          <For each={labelledBoxes()}>
            {({ b, first }) => (
              <div
                class="layout-box"
                data-kind={b.kind}
                data-path={b.text}
                data-name={b.name}
                data-state={b.text === selectedText() ? "selected" : dragging(b.path) ? "dragging" : b.text === hover() ? "hover" : undefined}
                data-problem={problemPaths().has(b.text) ? "" : undefined}
                style={{ left: `${String(b.x)}px`, top: `${String(b.y)}px`, width: `${String(b.w)}px`, height: `${String(b.h)}px` }}
              >
                <Show when={first && (b.kind === "entry" || b.text === selectedText() || b.text === hover())}>
                  <span class="layout-box-label">{nameOf(b)}</span>
                </Show>
              </div>
            )}
          </For>
          <Show when={dragShown()?.drop}>
            {(d) => <div class="layout-drop" style={{ left: `${String(d().bar.x)}px`, top: `${String(d().bar.y)}px`, width: `${String(d().bar.w)}px`, height: `${String(d().bar.h)}px` }} />}
          </Show>
        </div>
      </Portal>
      <header class="tool-panel-head">
        <h2>{props.title}</h2>
        <button type="button" class="layout-undo" disabled={history().past.length === 0} onClick={undo} title="Undo (Ctrl+Z)">
          {icon("undo", "Undo")}
        </button>
        <button type="button" class="layout-redo" disabled={history().future.length === 0} onClick={redo} title="Redo (Ctrl+Shift+Z)">
          {icon("redo", "Redo")}
        </button>
        <button type="button" class="close" aria-label="Close layout" onClick={() => { props.onClose(); }}>
          {icon("close")}
        </button>
      </header>
      <Show when={props.modes.length > 1}>
        <div class="layout-modes" role="radiogroup" aria-label="Whose layout">
          <For each={props.modes}>
            {(m) => (
              <button type="button" role="radio" aria-checked={mode() === m} data-mode={m} onClick={() => { setMode(m); }}>
                {m === "everyone" ? "For everyone" : "Just for you"}
              </button>
            )}
          </For>
        </div>
      </Show>
      <p class="layout-hint">Press a part of the page to select it; drag a part to move it.</p>
      <Show when={problems().some((p) => p.entry === null)}>
        <ul class="layout-problems" role="alert">
          <For each={problems().filter((p) => p.entry === null)}>{(p) => <li>{p.message}</li>}</For>
        </ul>
      </Show>
      <Show when={selectedNode()} keyed>
        {({ path, node }) => (
          <section class="layout-inspector" aria-label="Selected">
            {isRegion(node) ? (
              <RegionInspector
                node={node}
                isRoot={path.at.length === 0}
                onChange={(c) => { change(setRegion(now(), path, c)); }}
                onAdd={() => { setPicking({ region: path, index: node.children.length }); }}
                onAddRegion={() => { change(insert(now(), path, node.children.length, keyed(newRegion("region", node.dir === "row" ? "column" : "row")))); }}
                onRemove={() => { change(remove(now(), path)); setSelected(null); }}
                icon={icon}
              />
            ) : (
              <EntryInspector
                module={node.module}
                options={node.options}
                described={catalog[node.module]}
                problems={problemFor(node).map((p) => p.message)}
                onChange={(o) => { change(setOptions(now(), path, o)); }}
                onAddAfter={() => { setPicking({ region: { tree: path.tree, at: path.at.slice(0, -1) }, index: (path.at[path.at.length - 1] ?? 0) + 1 }); }}
                onRemove={() => { change(remove(now(), path)); setSelected(null); }}
                icon={icon}
              />
            )}
          </section>
        )}
      </Show>
      <Show when={picking()} keyed>
        {(at) => (
          <Picker
            catalog={catalog}
            tree={at.region.tree}
            onPreview={(name) => { setPreviewing(name === null ? null : insert(now(), at.region, at.index, newEntry(name))); }}
            onPick={(name) => {
              setPreviewing(null);
              change(insert(now(), at.region, at.index, keyed(newEntry(name))));
              setSelected({ tree: at.region.tree, at: [...at.region.at, at.index] });
              setPicking(null);
            }}
            onCancel={() => { setPreviewing(null); setPicking(null); }}
            icon={icon}
          />
        )}
      </Show>
      <Outline c={now()} catalog={catalog} selected={selected()} problems={problemPaths()} onSelect={setSelected} onMove={(from, to, index) => { change(move(now(), from, to, index)); }} allowed={allowedFor} />
      <footer class="tool-panel-foot layout-save">
        <span class="layout-status" role="status">{status()}</span>
        <Failed reason={saving.failed()} />
        <Show when={props.reset !== null && mode() === "mine"}>
          <button type="button" data-save="reset" onClick={() => { const reset = props.reset; if (reset !== null) void saving.attempt(reset()).then((o) => { setStatus(o.ok ? "Back to the space's own" : "Couldn't reset"); }); }}>
            Use the space's own
          </button>
        </Show>
        <button type="button" class="primary" data-save={mode()} disabled={history().past.length === 0} onClick={() => void save(mode())}>
          {mode() === "everyone" ? "Publish" : "Save for me"}
        </button>
      </footer>
    </aside>
  );
}

const DIR_NAMES = { row: "Row", column: "Column", stack: "Layers", tabs: "Tabs" } as const;

function RegionInspector(props: { node: import("../../ui/composition.ts").Region; isRoot: boolean; onChange: (c: Partial<Pick<import("../../ui/composition.ts").Region, "region" | "dir" | "size" | "toggle" | "hidden" | "label">>) => void; onAdd: () => void; onAddRegion: () => void; onRemove: () => void; icon: IconFn }) {
  const { node } = props;
  return (
    <>
      <h3 class="layout-inspector-title">Region: {node.region}</h3>
      <label class="layout-field">
        <span>Name</span>
        <input data-field="region" value={node.region} onChange={(e) => { props.onChange({ region: e.currentTarget.value.trim() || node.region }); }} />
      </label>
      <fieldset class="layout-field">
        <legend>Arranged as</legend>
        <span class="layout-choices">
          <For each={["row", "column", "stack", "tabs"] as const}>
            {(d) => (
              <button type="button" aria-pressed={node.dir === d} data-dir-choice={d} onClick={() => { props.onChange({ dir: d }); }}>
                {DIR_NAMES[d]}
              </button>
            )}
          </For>
        </span>
      </fieldset>
      <label class="layout-field">
        <span>Size (px, along its parent; empty takes what's left)</span>
        <input type="number" min={0} data-field="size" value={node.size ?? ""} onChange={(e) => { const v = Number(e.currentTarget.value); props.onChange({ size: e.currentTarget.value === "" || !(v > 0) ? null : Math.round(v) }); }} />
      </label>
      <label class="layout-field">
        <span>Label (its tab, inside tabs)</span>
        <input data-field="label" value={node.label ?? ""} placeholder={node.region} onChange={(e) => { props.onChange({ label: e.currentTarget.value.trim() === "" ? undefined : e.currentTarget.value.trim() }); }} />
      </label>
      <label class="layout-field">
        <span>Shown or hidden by the setting</span>
        <input data-field="toggle" value={node.toggle ?? ""} placeholder="none: always shown" onChange={(e) => { props.onChange({ toggle: e.currentTarget.value.trim() === "" ? null : e.currentTarget.value.trim() }); }} />
      </label>
      <Show when={node.toggle !== null}>
        <label class="layout-field layout-check">
          <input type="checkbox" data-field="hidden" checked={node.hidden === true} onChange={(e) => { props.onChange({ hidden: e.currentTarget.checked }); }} />
          <span>Hidden until shown</span>
        </label>
      </Show>
      <div class="layout-actions">
        <button type="button" data-action="add" onClick={() => { props.onAdd(); }}>
          {props.icon("add")} Add a part
        </button>
        <button type="button" data-action="add-region" onClick={() => { props.onAddRegion(); }}>
          {props.icon("add")} Add a region
        </button>
        <Show when={!props.isRoot}>
          <button type="button" data-action="remove" onClick={() => { props.onRemove(); }}>
            {props.icon("trash")} Remove
          </button>
        </Show>
      </div>
    </>
  );
}

function EntryInspector(props: { module: string; options: Record<string, Json>; described: Described | undefined; problems: readonly string[]; onChange: (o: Record<string, Json>) => void; onAddAfter: () => void; onRemove: () => void; icon: IconFn }) {
  const d = props.described;
  return (
    <>
      <h3 class="layout-inspector-title">{d?.label ?? props.module}</h3>
      <p class="layout-description">{d?.description ?? "This module isn't one the app has."}</p>
      <Show when={props.problems.length > 0}>
        <ul class="layout-problems" role="alert">
          <For each={props.problems}>{(p) => <li>{p}</li>}</For>
        </ul>
      </Show>
      <For each={Object.entries(d?.fields ?? {})}>
        {([k, f]) => (
          <FieldControl
            name={k}
            field={f}
            value={props.options[k]}
            icon={props.icon}
            onChange={(v) => {
              const rest = Object.fromEntries(Object.entries(props.options).filter(([key]) => key !== k));
              props.onChange(v === undefined ? rest : { ...rest, [k]: v });
            }}
          />
        )}
      </For>
      <div class="layout-actions">
        <button type="button" data-action="add-after" onClick={() => { props.onAddAfter(); }}>
          {props.icon("add")} Add a part after
        </button>
        <button type="button" data-action="remove" onClick={() => { props.onRemove(); }}>
          {props.icon("trash")} Remove
        </button>
      </div>
    </>
  );
}

/** Words for an option's name: `childName` → "Child name". */
const words = (k: string) => {
  const s = k.replace(/([a-z])([A-Z])/g, "$1 $2").toLowerCase();
  return s.charAt(0).toUpperCase() + s.slice(1);
};

/** The control an option's kind asks for. Setting an option back to its default takes it out of the stored options. */
function FieldControl(props: { name: string; field: Field<unknown>; value: Json | undefined; onChange: (v: Json | undefined) => void; icon: IconFn }) {
  const { field: f, name } = props;
  const label = words(name);
  const set = (v: Json | undefined) => { props.onChange(v === undefined || JSON.stringify(v) === JSON.stringify(f.fallback) ? undefined : v); };
  const value = () => props.value;
  return (
    <Switch>
      <Match when={f.kind === "bool" ? f : null}>
        {(b) => (
          <label class="layout-field" data-option={name} data-kind="bool">
            <span>
              <input type="checkbox" checked={((v) => (typeof v === "boolean" ? v : b().fallback))(value())} onChange={(e) => { set(e.currentTarget.checked); }} /> {label}
            </span>
          </label>
        )}
      </Match>
      <Match when={f.kind === "text" ? f : null}>
        {(t) => (
          <label class="layout-field" data-option={name} data-kind="text">
            <span>{label}</span>
            <input value={((v) => (typeof v === "string" ? v : (t().fallback ?? "")))(value())} placeholder={t().fallback === null ? "none" : undefined} onChange={(e) => { set(t().fallback === null && e.currentTarget.value === "" ? undefined : e.currentTarget.value); }} />
          </label>
        )}
      </Match>
      <Match when={f.kind === "int" ? f : null}>
        {(n) => (
          <label class="layout-field" data-option={name} data-kind="int">
            <span>{label}</span>
            <input type="number" min={0} step={1} value={((v) => (typeof v === "number" ? v : (n().fallback ?? "")))(value())} placeholder={n().fallback === null ? "none" : undefined} onChange={(e) => { const v = e.currentTarget.value; set(v === "" ? undefined : Math.max(0, Math.round(Number(v)))); }} />
          </label>
        )}
      </Match>
      <Match when={f.kind === "choice" ? f : null}>
        {(c) => (
          <fieldset class="layout-field" data-option={name} data-kind="choice">
            <legend>{label}</legend>
            <span class="layout-choices">
              <For each={c().choices}>
                {(choice) => (
                  <button type="button" aria-pressed={((v) => (typeof v === "string" ? v : c().fallback))(value()) === choice} data-choice={choice} onClick={() => { set(choice); }}>
                    {choice}
                  </button>
                )}
              </For>
            </span>
          </fieldset>
        )}
      </Match>
      <Match when={f.kind === "choices" ? f : null}>
        {(c) => {
          const now = () => {
            const v = value();
            return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [...c().fallback];
          };
          return (
            <fieldset class="layout-field" data-option={name} data-kind="choices">
              <legend>{label}</legend>
              <For each={c().choices}>
                {(choice) => (
                  <label class="layout-check">
                    <input type="checkbox" checked={now().includes(choice)} onChange={(e) => { set(e.currentTarget.checked ? c().choices.filter((x) => x === choice || now().includes(x)) : now().filter((x) => x !== choice)); }} /> {choice}
                  </label>
                )}
              </For>
            </fieldset>
          );
        }}
      </Match>
      <Match when={f.kind === "texts" || f.kind === "values" ? f : null}>
        {(l) => {
          const list = (): (string | number)[] => {
            const v = value();
            const fallback = l().fallback;
            return Array.isArray(v) ? v.filter((x): x is string | number => typeof x === "string" || typeof x === "number") : Array.isArray(fallback) ? [...(fallback as readonly (string | number)[])] : [];
          };
          return <ListControl label={label} name={name} list={list()} numbers={f.kind === "values"} onChange={set} icon={props.icon} />;
        }}
      </Match>
      <Match when={f.kind === "json" ? f : null}>
        {(j) => <JsonControl label={label} name={name} value={value() ?? j().fallback} onChange={set} />}
      </Match>
    </Switch>
  );
}

function ListControl(props: { label: string; name: string; list: readonly (string | number)[]; numbers: boolean; onChange: (v: Json) => void; icon: IconFn }) {
  const [adding, setAdding] = createSignal("");
  const parse = (t: string): string | number => (props.numbers && t.trim() !== "" && Number.isFinite(Number(t)) ? Number(t) : t);
  return (
    <fieldset class="layout-field" data-option={props.name} data-kind="list">
      <legend>{props.label}</legend>
      <ol class="layout-list">
        <For each={props.list}>
          {(v, i) => (
            <li>
              <input value={String(v)} aria-label={`${props.label} ${String(i() + 1)}`} onChange={(e) => { props.onChange(props.list.map((x, j) => (j === i() ? parse(e.currentTarget.value) : x))); }} />
              <button type="button" disabled={i() === 0} onClick={() => { const l = [...props.list]; const [x] = l.splice(i(), 1); if (x !== undefined) l.splice(i() - 1, 0, x); props.onChange(l); }}>
                {props.icon("chevron-up", "Move up")}
              </button>
              <button type="button" onClick={() => { props.onChange(props.list.filter((_, j) => j !== i())); }}>
                {props.icon("close", `Remove ${String(v)}`)}
              </button>
            </li>
          )}
        </For>
      </ol>
      <form
        class="layout-list-add"
        onSubmit={(e) => {
          e.preventDefault();
          if (adding().trim() === "") return;
          props.onChange([...props.list, parse(adding().trim())]);
          setAdding("");
        }}
      >
        <input value={adding()} placeholder="Add…" aria-label={`Add to ${props.label}`} onInput={(e) => { setAdding(e.currentTarget.value); }} />
      </form>
    </fieldset>
  );
}

function JsonControl(props: { label: string; name: string; value: Json; onChange: (v: Json) => void }) {
  const [bad, setBad] = createSignal(false);
  return (
    <label class="layout-field" data-option={props.name} data-kind="json">
      <span>{props.label}</span>
      <textarea
        rows={3}
        value={JSON.stringify(untrack(() => props.value), null, 1)}
        aria-invalid={bad()}
        onChange={(e) => {
          try {
            props.onChange(JSON.parse(e.currentTarget.value) as Json);
            setBad(false);
          } catch {
            setBad(true);
          }
        }}
      />
    </label>
  );
}

/** The modules that can go where a part is being added, found by name or what they do; pointing at one previews it in place. */
function Picker(props: { catalog: Readonly<Record<string, Described>>; tree: TreeName; onPreview: (name: string | null) => void; onPick: (name: string) => void; onCancel: () => void; icon: IconFn }) {
  const [q, setQ] = createSignal("");
  const list = () => {
    const query = q().trim().toLowerCase();
    return Object.entries(props.catalog).filter(([name, d]) => placesIn(d, props.tree) && (query === "" || `${name} ${d.label} ${d.description}`.toLowerCase().includes(query)));
  };
  let search!: HTMLInputElement;
  createEffect(() => { search.focus(); });
  return (
    <section class="layout-picker" aria-label="Add a part" onKeyDown={(e) => { if (e.key === "Escape") props.onCancel(); }}>
      <header>
        <input ref={search} class="layout-picker-search" type="search" placeholder={props.tree === "item" ? "Add a part to each item…" : "Add a part…"} aria-label="Find a part" value={q()} onInput={(e) => { setQ(e.currentTarget.value); }} />
        <button type="button" class="close" aria-label="Cancel" onClick={() => { props.onCancel(); }}>
          {props.icon("close")}
        </button>
      </header>
      <ul aria-label="Parts" onMouseLeave={() => { props.onPreview(null); }}>
        <For each={list()}>
          {([name, d]) => (
            <li>
              <button type="button" data-module={name} onMouseEnter={() => { props.onPreview(name); }} onFocus={() => { props.onPreview(name); }} onClick={() => { props.onPick(name); }}>
                <b>{d.label}</b>
                <span>{d.description}</span>
              </button>
            </li>
          )}
        </For>
        <Show when={list().length === 0}>
          <li class="layout-picker-none">No part matches.</li>
        </Show>
      </ul>
    </section>
  );
}

/** Both trees as nested rows, each selectable and draggable onto a region or before another part. */
function Outline(props: { c: Composition; catalog: Readonly<Record<string, Described>>; selected: Path | null; problems: ReadonlySet<string>; onSelect: (p: Path) => void; onMove: (from: Path, to: Path, index: number) => void; allowed: (p: Path) => (tree: TreeName) => boolean }) {
  let dragging: Path | null = null;
  const tree = (name: TreeName, title: string) => (
    <section class="layout-outline-tree">
      <h3>{title}</h3>
      <ul>
        <For each={walk(props.c, name)}>
          {({ path, node, depth }) => {
            const text = pathText(path);
            const region = isRegion(node);
            const dropTo = (): { to: Path; index: number } => (isRegion(node) ? { to: path, index: node.children.length } : { to: { tree: path.tree, at: path.at.slice(0, -1) }, index: path.at[path.at.length - 1] ?? 0 });
            return (
              <li style={{ "--depth": String(depth) }}>
                <button
                  type="button"
                  class="layout-row"
                  data-path={text}
                  data-kind={region ? "region" : "entry"}
                  data-problem={props.problems.has(text) ? "" : undefined}
                  aria-current={props.selected !== null && samePath(props.selected, path) ? "true" : undefined}
                  draggable={path.at.length > 0}
                  onClick={() => { props.onSelect(path); }}
                  onDragStart={(e) => { dragging = path; e.dataTransfer?.setData("text/plain", text); }}
                  onDragEnd={() => { dragging = null; }}
                  onDragOver={(e) => {
                    if (dragging === null) return;
                    const { to } = dropTo();
                    if (props.allowed(dragging)(to.tree)) e.preventDefault();
                  }}
                  onDrop={(e) => {
                    e.preventDefault();
                    if (dragging === null) return;
                    const { to, index } = dropTo();
                    props.onMove(dragging, to, index);
                    dragging = null;
                  }}
                >
                  {isRegion(node) ? <span class="layout-row-region">{node.region} <small>{node.dir}{node.size === null ? "" : ` · ${String(node.size)}px`}{node.toggle === null ? "" : " · toggled"}</small></span> : <span>{props.catalog[node.module]?.label ?? node.module}</span>}
                </button>
              </li>
            );
          }}
        </For>
      </ul>
    </section>
  );
  return (
    <nav class="layout-outline" aria-label="Outline">
      {tree("layout", "Page")}
      {tree("item", "Inside each item")}
    </nav>
  );
}
