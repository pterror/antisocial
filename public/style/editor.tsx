/**
 * The look editor. Its default view is the theme: a few settings that change the whole page.
 * Picking anything on the live page opens the element level: design-tool controls for that
 * element, all elements like it, or the tokens it uses, in any state (hover, focus, active,
 * selected), forced in the preview. The CSS view is the stylesheet itself, in interact's editor.
 *
 * The stylesheet text is the one truth: every control is an edit to it, so the views can't
 * disagree. Every change is drawn at once; nothing reaches anyone else until it is published.
 * Undo and redo cover every view and outlast a reload (`history.ts`). The space is drawn with
 * exactly what others will see: an owner's sheet goes through the owner CSS policy, and what it
 * drops is said where it was set.
 *
 * Picking blocks the page's own clicks while it is on. The Pick/Use switch turns it off, and
 * holding Alt lets a click through.
 */
import type { EditorView } from "@codemirror/view";
import { viewUpdates } from "@pterror/interact-editor";
import { modifierHeld } from "@pterror/interact-keybinds";
import { createEffect, createMemo, createRenderEffect, createSignal, For, on, onCleanup, Show, untrack } from "solid-js";
import { sanitise } from "../../src/owner-css.ts";
import { Editor, type EditorCommands } from "../text/editor.tsx";
import { Failed, useFailure, type Answered } from "../failure.tsx";
import { Canvas, boxOf, measure, type Box, type Corner, type Measure, type Modifiers } from "./canvas.tsx";
import { Choice } from "./controls.tsx";
import type { SheetEdit } from "./edit.ts";
import { ElementPanel, reach, sideDecls, type Side, type Sides } from "./element-panel.tsx";
import { history as makeHistory, type Keep } from "./history.ts";
import { removeDeclaration, ruleAt, rulesOf, setDeclaration } from "./model.ts";
import { force, forcedRules, hookElement, hookOf, inState, matching, pickColour, resolveColour, seenBackground, selectorFor, tokenOf, trail, type State } from "./page.ts";
import type { Swatch } from "./picker.tsx";
import { setAll } from "./theme.ts";
import { ThemePanel } from "./theme-panel.tsx";
import { TOKENS } from "./tokens.ts";

export interface LookEditorProps {
  /**
   * Which sheet: a space's owner sheet (everyone who views the space runs it, so it goes through
   * the owner CSS policy, and tokens are set on `:host`), or the viewer's own theme (only they
   * run it; tokens on `:root, :host`, so it reaches the page and every space).
   */
  sheet: "owner" | "theme";
  /** The published text. */
  published: string;
  /** Names this sheet's draft and history in the browser: the same key opens the same history. */
  draftKey: string;
  /** The space's shadow root, for picking, forcing states and reading what's drawn; null when there is no space to pick in (a theme edited from settings). */
  root: ShadowRoot | null;
  /** Draws `css` as the sheet, live; null when editing ends, to draw what's published again. */
  preview: (css: string | null) => void;
  publish: (css: string) => Promise<Answered>;
  commands: EditorCommands;
  title: string;
  onClose: () => void;
  /** Where the history is kept; the browser's localStorage unless given. */
  keep?: Keep;
  /** What an owner's sheet is attached to, of the choices offered (a page, a site, the whole space); none to offer no choice. */
  attach?: { value: string; options: readonly { key: string; label: string }[]; onChange: (key: string) => void };
}

type View = "theme" | "element" | "css";
type Scope = "one" | "class" | "token";
type Status = "published" | "draft" | "publishing" | "failed";

interface Picked {
  el: Element;
  hook: string;
  /** A selector that finds the element again if the page draws it anew. */
  one: string | null;
  path: string[];
}

const isMac = typeof navigator !== "undefined" && navigator.platform.startsWith("Mac");
const mod = (e: KeyboardEvent) => (isMac ? e.metaKey : e.ctrlKey);

function storage(): Keep {
  try {
    return window.localStorage;
  } catch {
    const m = new Map<string, string>();
    return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, v) };
  }
}

export function LookEditor(props: LookEditorProps) {
  const hist = makeHistory(props.keep ?? storage(), `look-history:${props.draftKey}`, untrack(() => props.published));
  const [state, setState] = createSignal(hist.get());
  onCleanup(
    hist.watch(() => {
      setState(hist.get());
    }),
  );
  const text = () => state().present;
  const [published, setPublished] = createSignal(untrack(() => props.published));
  createEffect(on(() => props.published, setPublished, { defer: true }));
  const [publishing, setPublishing] = createSignal(false);
  const publish = useFailure();
  const status = (): Status => (publishing() ? "publishing" : publish.failed() !== null ? "failed" : text() === published() ? "published" : "draft");

  const [view, setView] = createSignal<View>("theme");
  const [picking, setPicking] = createSignal(untrack(() => props.root) !== null);
  const [picked, setPicked] = createSignal<Picked | null>(null);
  const [scope, setScope] = createSignal<Scope>("class");
  const [pseudo, setPseudo] = createSignal<State>("none");
  const [sides, setSides] = createSignal<Sides>("each");
  const [hover, setHover] = createSignal<{ box: Box; label: string } | null>(null);
  const [reached, setReached] = createSignal<Box[]>([]);
  const [measured, setMeasured] = createSignal<Measure | null>(null);
  // Bumped the frame after each preview is drawn, so what's read from the page (computed styles, swatches) is read again.
  const [frame, setFrame] = createSignal(0);
  const [source, setSource] = createSignal<EditorView | null>(null);
  const alt = modifierHeld({ modifier: "Alt" });
  const [altHeld, setAltHeld] = createSignal(false);
  onCleanup(
    alt.watch(() => {
      setAltHeld(alt.get());
    }),
  );
  onCleanup(() => {
    alt.stop();
  });

  const policed = props.sheet === "owner";
  const tokenSelector = policed ? ":host" : ":root, :host";
  const rules = createMemo(() => rulesOf(text()));
  const dropped = createMemo(() => (policed ? sanitise(text()).dropped : []));
  const root = () => props.root;

  // The element, found again if the page drew it anew.
  const el = createMemo(() => {
    const p = picked();
    const r = root();
    text();
    if (p === null) return null;
    return p.el.isConnected || r === null || p.one === null ? p.el : (matching(r, p.one)[0] ?? p.el);
  });
  const writeSelector = () => {
    const p = picked();
    return p === null ? null : scope() === "one" ? (p.one ?? p.hook) : p.hook;
  };
  const selector = () => {
    const w = writeSelector();
    return w === null ? null : inState(w, pseudo());
  };
  const reachedEls = createMemo(() => {
    const r = root();
    const w = writeSelector();
    text();
    el();
    return r === null || w === null ? [] : matching(r, w).slice(0, 200);
  });

  // Forced states: mark what the scope reaches and draw the state's rules on it.
  createRenderEffect(() => {
    onCleanup(force(reachedEls(), pseudo()));
  });
  const forced = createMemo(() => {
    const r = root();
    return r === null ? "" : forcedRules(r.adoptedStyleSheets, text(), pseudo());
  });
  createRenderEffect(() => {
    props.preview(text() + forced());
    const f = requestAnimationFrame(() => {
      setFrame((n) => n + 1);
    });
    onCleanup(() => {
      cancelAnimationFrame(f);
    });
  });
  onCleanup(() => {
    props.preview(null);
  });

  const change = (next: string, group?: string) => {
    hist.change(next, group);
    publish.clear();
  };
  const end = () => {
    hist.close();
  };
  const set = (sel: string, property: string, value: string | null, group?: string) => {
    const t = hist.get().present;
    const c = value === null || value.trim() === "" ? removeDeclaration(t, sel, property) : setDeclaration(t, sel, property, value.trim());
    if (c !== null) change(t.slice(0, c.from) + c.insert + t.slice(c.to), group);
  };
  const doPublish = async () => {
    const t = hist.get().present;
    setPublishing(true);
    const out = await publish.attempt(props.publish(t));
    if (out.ok) {
      setPublished(t);
      hist.published(t);
    }
    setPublishing(false);
  };

  // Undo, redo and publish from anywhere in the editor or the page, but not from someone else's text field.
  let panel!: HTMLElement;
  const key = (e: KeyboardEvent) => {
    if (!mod(e)) return;
    const t = e.composedPath()[0];
    const inPanel = t instanceof Node && panel.contains(t);
    const editable = t instanceof HTMLElement && (t.isContentEditable || t instanceof HTMLInputElement || t instanceof HTMLTextAreaElement);
    if (!inPanel && editable) return;
    const k = e.key.toLowerCase();
    const act = k === "z" && !e.shiftKey ? hist.undo : (k === "z" && e.shiftKey) || k === "y" ? hist.redo : k === "s" ? () => void doPublish() : null;
    if (act === null) return;
    e.preventDefault();
    e.stopPropagation();
    act();
  };
  document.addEventListener("keydown", key, true);
  onCleanup(() => {
    document.removeEventListener("keydown", key, true);
  });

  // Picking: hover outlines what a press would pick; a press picks it instead of doing what it would. Alt lets it through.
  createEffect(() => {
    const r = root();
    if (!picking() || r === null) return;
    const target = (e: Event) => {
      const t = e.composedPath()[0];
      return t instanceof Element ? t : null;
    };
    const through = (e: Event) => (e as MouseEvent).altKey || (e.composedPath()[0] instanceof Element && (e.composedPath()[0] as Element).closest("[data-look-eyedropper]") !== null);
    const move = (e: Event) => {
      if (through(e)) {
        setHover(null);
        return;
      }
      const at = hookElement(target(e));
      const hook = hookOf(at);
      setHover(hook !== null && at !== null ? { box: boxOf(at), label: hook } : null);
    };
    const click = (e: Event) => {
      if (through(e) || r.host.hasAttribute("data-look-eyedropper")) return;
      const at = hookElement(target(e));
      const hook = hookOf(at);
      if (hook === null || at === null) return;
      e.preventDefault();
      e.stopPropagation();
      setPicked({ el: at, hook, one: selectorFor(r, at), path: trail(at) });
      setView("element");
    };
    const leave = () => {
      setHover(null);
    };
    r.addEventListener("pointermove", move);
    r.addEventListener("click", click, true);
    r.host.addEventListener("pointerleave", leave);
    onCleanup(() => {
      r.removeEventListener("pointermove", move);
      r.removeEventListener("click", click, true);
      r.host.removeEventListener("pointerleave", leave);
      setHover(null);
    });
  });

  // Outlines and handles follow the page as it moves.
  createEffect(() => {
    const e = el();
    const els = reachedEls();
    if (e === null) {
      setReached([]);
      setMeasured(null);
      return;
    }
    let f = 0;
    const tick = () => {
      setReached(els.map(boxOf));
      setMeasured(measure(e));
      f = requestAnimationFrame(tick);
    };
    tick();
    onCleanup(() => {
      cancelAnimationFrame(f);
    });
  });

  // The CSS view's cursor picks the rule it's in.
  createEffect(() => {
    const s = source();
    const r = root();
    if (s === null || r === null) return;
    onCleanup(
      viewUpdates(s, (u) => {
        if (!u.selectionSet || !u.transactions.some((t) => t.isUserEvent("select"))) return;
        const rule = ruleAt(rulesOf(u.state.doc.toString()), u.state.selection.main.head);
        const found = rule === undefined ? undefined : matching(r, rule.selector)[0];
        const hook = hookOf(found ?? null);
        if (found !== undefined && hook !== null) setPicked({ el: found, hook, one: selectorFor(r, found), path: trail(found) });
      }),
    );
  });

  // Typing in the CSS view: one undo step per pause.
  let typing = 0;
  const typed = (t: string) => {
    change(t, "type");
    clearTimeout(typing);
    typing = window.setTimeout(end, 800);
  };

  const probeRoot = () => root() ?? document.documentElement;
  const current = (token: string) => {
    frame();
    const r = root();
    return getComputedStyle(r === null ? document.documentElement : r.host).getPropertyValue(token).trim();
  };
  const swatches = createMemo((): Swatch[] => {
    frame();
    const p = probeRoot();
    return TOKENS.filter((t) => t.kind === "color").flatMap((t) => {
      const c = resolveColour(p, `var(${t.name})`);
      return c === null ? [] : [{ label: t.label, css: `var(${t.name})`, colour: c }];
    });
  });
  const edit: SheetEdit = {
    get text() {
      return text();
    },
    get rules() {
      return rules();
    },
    get dropped() {
      return dropped();
    },
    set,
    setAll: (sel, decls, group) => {
      change(setAll(hist.get().present, sel, decls), group);
    },
    end,
    tokenSelector,
    get swatches() {
      return swatches();
    },
    resolve: (css) => resolveColour(probeRoot(), css),
    pickFromPage: () => {
      const r = root();
      return r === null ? Promise.resolve(null) : pickColour(r);
    },
  };

  const onSide = (kind: "padding" | "margin", side: Side, px: number, mods: Modifiers) => {
    const s = selector();
    const e = el();
    if (s === null || e === null) return;
    const link: Sides = mods.shift ? "all" : mods.alt ? "opposite" : sides();
    edit.setAll(s, sideDecls(edit, s, kind, reach(side, link), px, getComputedStyle(e)), `canvas:${kind}-${side}`);
  };
  const onCorner = (corner: Corner | null, px: number) => {
    const s = selector();
    if (s === null) return;
    if (corner === null) edit.set(s, "border-radius", `${String(px)}px`, "canvas:radius");
    else edit.set(s, `border-${corner}-radius`, `${String(px)}px`, `canvas:radius-${corner}`);
  };
  const tokenFor = () => {
    const e = el();
    const r = root();
    return scope() === "token" && e !== null && r !== null ? (property: string) => tokenOf(r.adoptedStyleSheets, e, property) : null;
  };
  const interacting = () => !picking() || altHeld();
  const seen = (e: Element) => {
    frame();
    return seenBackground(e);
  };
  /** What the element level edits, when something is picked and found on the page. */
  const target = createMemo(() => {
    const p = picked();
    const e = el();
    const s = selector();
    return p === null || e === null || s === null ? null : { picked: p, el: e };
  });

  return (
    <aside class="tool-panel look-editor" ref={panel} aria-label={`Look editor: ${props.title}`} data-status={status()} data-view={view()}>
      <div class="look-top">
      <header class="tool-panel-head look-head">
        <h2>{props.title}</h2>
        <button type="button" class="look-undo" aria-label="Undo" title={`Undo (${isMac ? "⌘" : "Ctrl+"}Z)`} disabled={state().past.length === 0} onClick={() => { hist.undo(); }} />
        <button type="button" class="look-redo" aria-label="Redo" title={`Redo (${isMac ? "⇧⌘Z" : "Ctrl+Shift+Z"})`} disabled={state().future.length === 0} onClick={() => { hist.redo(); }} />
        <button type="button" class="close" aria-label="Close look editor" onClick={() => { props.onClose(); }} />
      </header>
      <div class="look-publish">
        <output class="style-status look-status" data-state={status()}>
          {status() === "published" ? "Published" : status() === "publishing" ? "Publishing…" : status() === "failed" ? "Not published" : "Draft: only you see this"}
        </output>
        <button type="button" class="look-publish-button" disabled={status() === "published" || status() === "publishing"} onClick={() => void doPublish()}>
          Publish
        </button>
        <Failed reason={publish.failed()} />
      </div>
      <Show when={props.attach}>
        {(a) => (
          <div class="look-attach">
            <span class="look-attach-label">Applies to</span>
            <Choice<string> label="Applies to" name="attach" value={a().value} onChange={a().onChange} options={a().options} />
          </div>
        )}
      </Show>
      </div>
      <div class="look-modes">
        <Choice<View>
          label="View"
          name="view"
          value={view()}
          onChange={setView}
          options={[
            { key: "theme", label: "Theme" },
            { key: "element", label: "Element" },
            { key: "css", label: "CSS" },
          ]}
        />
        <Show when={root() !== null}>
          <Choice<"pick" | "use">
            label="Pointer"
            name="pointer"
            value={picking() ? "pick" : "use"}
            onChange={(k) => { setPicking(k === "pick"); }}
            options={[
              { key: "pick", label: "Pick" },
              { key: "use", label: "Use page" },
            ]}
          />
        </Show>
      </div>
      <Show when={root() !== null}>
        <p class="look-hint" data-state={interacting() ? "using" : "picking"}>
          {interacting() ? "Clicks reach the page." : "Click anything on the page to style it. Hold Alt to click through."}
        </p>
      </Show>

      <Show when={view() === "theme"}>
        <ThemePanel edit={edit} current={current} />
      </Show>

      <Show when={view() === "element"}>
        <Show when={target()} fallback={<p class="look-empty">{root() === null ? "Open this from a space to style its parts." : "Pick something on the page."}</p>}>
          {(t) => (
            <>
              <section class="look-section look-target" aria-labelledby="look-target-h">
                <h3 id="look-target-h">
                  <code>{selector()}</code>
                </h3>
                <Show when={t().picked.path.length > 1}>
                  <nav class="style-path" aria-label="Pick something around it">
                    <ol>
                      <For each={t().picked.path}>
                        {(h) => (
                          <li>
                            <button
                              type="button"
                              aria-current={h === t().picked.hook ? "true" : undefined}
                              onClick={() => {
                                const up = t().el.closest(h);
                                const r = root();
                                if (up !== null && r !== null) setPicked({ el: up, hook: h, one: selectorFor(r, up), path: t().picked.path });
                              }}
                            >
                              {h}
                            </button>
                          </li>
                        )}
                      </For>
                    </ol>
                  </nav>
                </Show>
                <Choice<Scope>
                  label="Change"
                  name="scope"
                  value={scope()}
                  onChange={setScope}
                  options={[
                    { key: "one", label: "This one" },
                    { key: "class", label: `All ${t().picked.hook}` },
                    { key: "token", label: "Its tokens" },
                  ]}
                />
                <p class="style-reach">
                  {scope() === "token" ? "Colours it takes from a token change the token, everywhere it's used." : reachedEls().length === 1 ? "1 element" : `${String(reachedEls().length)} elements`}
                  {scope() === "one" && t().picked.one === null ? " (no selector reaches it alone; changing all like it)" : ""}
                </p>
                <Choice<State>
                  label="State"
                  name="state"
                  value={pseudo()}
                  onChange={setPseudo}
                  options={[
                    { key: "none", label: "Normal" },
                    { key: "hover", label: "Hover" },
                    { key: "focus", label: "Focus" },
                    { key: "active", label: "Pressed" },
                    { key: "selected", label: "Selected" },
                  ]}
                />
              </section>
              <ElementPanel
                edit={edit}
                now={() => {
                  frame();
                  text();
                  return getComputedStyle(t().el);
                }}
                selector={selector() ?? ""}
                tokenFor={tokenFor()}
                seenOn={seen(t().el)}
                sides={sides()}
                onSides={setSides}
              />
            </>
          )}
        </Show>
      </Show>

      <section class="style-section style-source look-source" aria-labelledby="look-source-h" hidden={view() !== "css"}>
        <h3 id="look-source-h">CSS</h3>
        <Editor name="style-source" commands={props.commands} language="css" label="Stylesheet" placeholder=":host { --accent: tomato; }" value={text()} onChange={typed} onView={setSource} />
        <Show when={dropped().length > 0}>
          <ul class="style-dropped" aria-label="Not applied">
            <For each={dropped()}>
              {(d) => (
                <li>
                  <button
                    type="button"
                    onClick={() => {
                      source()?.dispatch({ selection: { anchor: d.from, head: d.to }, scrollIntoView: true });
                      source()?.focus();
                    }}
                  >
                    <code>{text().slice(d.from, d.to).trim().slice(0, 48)}</code> {d.reason}
                  </button>
                </li>
              )}
            </For>
          </ul>
        </Show>
      </section>
      <Show when={view() !== "css" && dropped().length > 0}>
        <p class="look-dropped-summary" role="status">
          {dropped().length === 1 ? "1 thing in this sheet isn't applied" : `${String(dropped().length)} things in this sheet aren't applied`}: see CSS.
        </p>
      </Show>

      <Canvas hover={interacting() ? null : hover()} reached={view() === "element" ? reached() : []} picked={view() === "element" && !interacting() ? measured() : null} onSide={onSide} onCorner={onCorner} onEnd={end} />
    </aside>
  );
}
