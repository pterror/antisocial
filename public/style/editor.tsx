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
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "preact/hooks";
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
  const hist = useMemo(() => makeHistory(props.keep ?? storage(), `look-history:${props.draftKey}`, props.published), [props.draftKey]);
  const [state, setState] = useState(hist.get());
  useEffect(() => {
    setState(hist.get());
    return hist.watch(() => {
      setState(hist.get());
    });
  }, [hist]);
  const text = state.present;
  const [published, setPublished] = useState(props.published);
  useEffect(() => {
    setPublished(props.published);
  }, [props.published]);
  const [publishing, setPublishing] = useState(false);
  const publish = useFailure();
  const status: Status = publishing ? "publishing" : publish.failed !== null ? "failed" : text === published ? "published" : "draft";

  const [view, setView] = useState<View>("theme");
  const [picking, setPicking] = useState(props.root !== null);
  const [picked, setPicked] = useState<Picked | null>(null);
  const [scope, setScope] = useState<Scope>("class");
  const [pseudo, setPseudo] = useState<State>("none");
  const [sides, setSides] = useState<Sides>("each");
  const [hover, setHover] = useState<{ box: Box; label: string } | null>(null);
  const [reached, setReached] = useState<Box[]>([]);
  const [measured, setMeasured] = useState<Measure | null>(null);
  const [, setFrame] = useState(0);
  const [source, setSource] = useState<EditorView | null>(null);
  const alt = useMemo(() => modifierHeld({ modifier: "Alt" }), []);
  const [altHeld, setAltHeld] = useState(false);
  useEffect(() => {
    const stop = alt.watch(() => {
      setAltHeld(alt.get());
    });
    return () => {
      stop();
      alt.stop();
    };
  }, []);

  const policed = props.sheet === "owner";
  const tokenSelector = policed ? ":host" : ":root, :host";
  const rules = useMemo(() => rulesOf(text), [text]);
  const dropped = useMemo(() => (policed ? sanitise(text).dropped : []), [text, policed]);
  const root = props.root;

  // The element, found again if the page drew it anew.
  const el = picked === null ? null : picked.el.isConnected || root === null || picked.one === null ? picked.el : (matching(root, picked.one)[0] ?? picked.el);
  const writeSelector = picked === null ? null : scope === "one" ? (picked.one ?? picked.hook) : picked.hook;
  const selector = writeSelector === null ? null : inState(writeSelector, pseudo);
  const reachedEls = useMemo(() => (root === null || writeSelector === null ? [] : matching(root, writeSelector).slice(0, 200)), [root, writeSelector, text, el]);

  // Forced states: mark what the scope reaches and draw the state's rules on it.
  useLayoutEffect(() => force(reachedEls, pseudo), [reachedEls, pseudo]);
  const forced = useMemo(() => (root === null ? "" : forcedRules(root.adoptedStyleSheets, text, pseudo)), [root, text, pseudo]);
  useLayoutEffect(() => {
    props.preview(text + forced);
    const f = requestAnimationFrame(() => {
      setFrame((n) => n + 1);
    });
    return () => {
      cancelAnimationFrame(f);
    };
  }, [text, forced]);
  useEffect(
    () => () => {
      props.preview(null);
    },
    [],
  );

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
  const panel = useRef<HTMLElement>(null);
  const latest = useRef({ doPublish });
  latest.current = { doPublish };
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (!mod(e)) return;
      const t = e.composedPath()[0];
      const inPanel = t instanceof Node && panel.current?.contains(t) === true;
      const editable = t instanceof HTMLElement && (t.isContentEditable || t instanceof HTMLInputElement || t instanceof HTMLTextAreaElement);
      if (!inPanel && editable) return;
      const k = e.key.toLowerCase();
      const act = k === "z" && !e.shiftKey ? hist.undo : (k === "z" && e.shiftKey) || k === "y" ? hist.redo : k === "s" ? () => void latest.current.doPublish() : null;
      if (act === null) return;
      e.preventDefault();
      e.stopPropagation();
      act();
    };
    document.addEventListener("keydown", key, true);
    return () => {
      document.removeEventListener("keydown", key, true);
    };
  }, [hist]);

  // Picking: hover outlines what a press would pick; a press picks it instead of doing what it would. Alt lets it through.
  useEffect(() => {
    if (!picking || root === null) return;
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
      if (through(e) || root.host.hasAttribute("data-look-eyedropper")) return;
      const t = target(e);
      const at = hookElement(t);
      const hook = hookOf(at);
      if (hook === null || at === null) return;
      e.preventDefault();
      e.stopPropagation();
      setPicked({ el: at, hook, one: selectorFor(root, at), path: trail(at) });
      setView("element");
    };
    const leave = () => {
      setHover(null);
    };
    root.addEventListener("pointermove", move);
    root.addEventListener("click", click, true);
    root.host.addEventListener("pointerleave", leave);
    return () => {
      root.removeEventListener("pointermove", move);
      root.removeEventListener("click", click, true);
      root.host.removeEventListener("pointerleave", leave);
      setHover(null);
    };
  }, [picking, root]);

  // Outlines and handles follow the page as it moves.
  useEffect(() => {
    if (el === null) {
      setReached([]);
      setMeasured(null);
      return;
    }
    let f = 0;
    const tick = () => {
      setReached(reachedEls.map(boxOf));
      setMeasured(measure(el));
      f = requestAnimationFrame(tick);
    };
    tick();
    return () => {
      cancelAnimationFrame(f);
    };
  }, [el, reachedEls]);

  // The CSS view's cursor picks the rule it's in.
  useEffect(() => {
    if (source === null || root === null) return;
    return viewUpdates(source, (u) => {
      if (!u.selectionSet || !u.transactions.some((t) => t.isUserEvent("select"))) return;
      const rule = ruleAt(rulesOf(u.state.doc.toString()), u.state.selection.main.head);
      const found = rule === undefined ? undefined : matching(root, rule.selector)[0];
      const hook = hookOf(found ?? null);
      if (found !== undefined && hook !== null) setPicked({ el: found, hook, one: selectorFor(root, found), path: trail(found) });
    });
  }, [source, root]);

  // Typing in the CSS view: one undo step per pause.
  const typing = useRef(0);
  const typed = (t: string) => {
    change(t, "type");
    clearTimeout(typing.current);
    typing.current = window.setTimeout(end, 800);
  };

  const probeRoot = root ?? document.documentElement;
  const current = (token: string) => getComputedStyle(root === null ? document.documentElement : root.host).getPropertyValue(token).trim();
  const swatches: Swatch[] = TOKENS.filter((t) => t.kind === "color").flatMap((t) => {
    const c = resolveColour(probeRoot, `var(${t.name})`);
    return c === null ? [] : [{ label: t.label, css: `var(${t.name})`, colour: c }];
  });
  const edit: SheetEdit = {
    text,
    rules,
    dropped,
    set,
    setAll: (sel, decls, group) => {
      change(setAll(hist.get().present, sel, decls), group);
    },
    end,
    tokenSelector,
    swatches,
    resolve: (css) => resolveColour(probeRoot, css),
    pickFromPage: () => (root === null ? Promise.resolve(null) : pickColour(root)),
  };

  const onSide = (kind: "padding" | "margin", side: Side, px: number, mods: Modifiers) => {
    if (selector === null || el === null) return;
    const link: Sides = mods.shift ? "all" : mods.alt ? "opposite" : sides;
    edit.setAll(selector, sideDecls(edit, selector, kind, reach(side, link), px, getComputedStyle(el)), `canvas:${kind}-${side}`);
  };
  const onCorner = (corner: Corner | null, px: number) => {
    if (selector === null) return;
    if (corner === null) edit.set(selector, "border-radius", `${String(px)}px`, "canvas:radius");
    else edit.set(selector, `border-${corner}-radius`, `${String(px)}px`, `canvas:radius-${corner}`);
  };
  const tokenFor = scope === "token" && el !== null && root !== null ? (property: string) => tokenOf(root.adoptedStyleSheets, el, property) : null;
  const interacting = !picking || altHeld;

  return (
    <aside class="tool-panel look-editor" ref={panel} aria-label={`Look editor: ${props.title}`} data-status={status} data-view={view}>
      <header class="tool-panel-head look-head">
        <h2>{props.title}</h2>
        <button type="button" class="look-undo" aria-label="Undo" title={`Undo (${isMac ? "⌘" : "Ctrl+"}Z)`} disabled={state.past.length === 0} onClick={hist.undo} />
        <button type="button" class="look-redo" aria-label="Redo" title={`Redo (${isMac ? "⇧⌘Z" : "Ctrl+Shift+Z"})`} disabled={state.future.length === 0} onClick={hist.redo} />
        <button type="button" class="close" aria-label="Close look editor" onClick={props.onClose} />
      </header>
      <div class="look-publish">
        <output class="style-status look-status" data-state={status}>
          {status === "published" ? "Published" : status === "publishing" ? "Publishing…" : status === "failed" ? "Not published" : "Draft: only you see this"}
        </output>
        <button type="button" class="look-publish-button" disabled={status === "published" || status === "publishing"} onClick={() => void doPublish()}>
          Publish
        </button>
        <Failed reason={publish.failed} />
      </div>
      <div class="look-modes">
        <Choice<View>
          label="View"
          name="view"
          value={view}
          onChange={setView}
          options={[
            { key: "theme", label: "Theme" },
            { key: "element", label: "Element" },
            { key: "css", label: "CSS" },
          ]}
        />
        {root !== null && (
          <Choice<"pick" | "use">
            label="Pointer"
            name="pointer"
            value={picking ? "pick" : "use"}
            onChange={(k) => { setPicking(k === "pick"); }}
            options={[
              { key: "pick", label: "Pick" },
              { key: "use", label: "Use page" },
            ]}
          />
        )}
      </div>
      {root !== null && <p class="look-hint" data-state={interacting ? "using" : "picking"}>{interacting ? "Clicks reach the page." : "Click anything on the page to style it. Hold Alt to click through."}</p>}

      {view === "theme" && <ThemePanel edit={edit} current={current} />}

      {view === "element" &&
        (picked === null || el === null || selector === null ? (
          <p class="look-empty">{root === null ? "Open this from a space to style its parts." : "Pick something on the page."}</p>
        ) : (
          <>
            <section class="look-section look-target" aria-labelledby="look-target-h">
              <h3 id="look-target-h">
                <code>{selector}</code>
              </h3>
              {picked.path.length > 1 && (
                <nav class="style-path" aria-label="Pick something around it">
                  <ol>
                    {picked.path.map((h) => (
                      <li key={h}>
                        <button
                          type="button"
                          aria-current={h === picked.hook ? "true" : undefined}
                          onClick={() => {
                            const up = el.closest(h);
                            if (up !== null && root !== null) setPicked({ el: up, hook: h, one: selectorFor(root, up), path: picked.path });
                          }}
                        >
                          {h}
                        </button>
                      </li>
                    ))}
                  </ol>
                </nav>
              )}
              <Choice<Scope>
                label="Change"
                name="scope"
                value={scope}
                onChange={setScope}
                options={[
                  { key: "one", label: "This one" },
                  { key: "class", label: `All ${picked.hook}` },
                  { key: "token", label: "Its tokens" },
                ]}
              />
              <p class="style-reach">
                {scope === "token" ? "Colours it takes from a token change the token, everywhere it's used." : reachedEls.length === 1 ? "1 element" : `${String(reachedEls.length)} elements`}
                {scope === "one" && picked.one === null ? " (no selector reaches it alone; changing all like it)" : ""}
              </p>
              <Choice<State>
                label="State"
                name="state"
                value={pseudo}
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
            <ElementPanel edit={edit} el={el} selector={selector} tokenFor={tokenFor} seenOn={seenBackground(el)} sides={sides} onSides={setSides} />
          </>
        ))}

      <section class="style-section style-source look-source" aria-labelledby="look-source-h" hidden={view !== "css"}>
        <h3 id="look-source-h">CSS</h3>
        <Editor name="style-source" commands={props.commands} language="css" label="Stylesheet" placeholder=":host { --accent: tomato; }" value={text} onChange={typed} onView={setSource} />
        {dropped.length > 0 && (
          <ul class="style-dropped" aria-label="Not applied">
            {dropped.map((d) => (
              <li key={`${String(d.from)}-${String(d.to)}`}>
                <button
                  type="button"
                  onClick={() => {
                    source?.dispatch({ selection: { anchor: d.from, head: d.to }, scrollIntoView: true });
                    source?.focus();
                  }}
                >
                  <code>{text.slice(d.from, d.to).trim().slice(0, 48)}</code> {d.reason}
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>
      {view !== "css" && dropped.length > 0 && (
        <p class="look-dropped-summary" role="status">
          {dropped.length === 1 ? "1 thing in this sheet isn't applied" : `${String(dropped.length)} things in this sheet aren't applied`}: see CSS.
        </p>
      )}

      <Canvas hover={interacting ? null : hover} reached={view === "element" ? reached : []} picked={view === "element" && !interacting ? measured : null} onSide={onSide} onCorner={onCorner} onEnd={end} />
    </aside>
  );
}
