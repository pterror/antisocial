/**
 * The handle notes apps show at the left of the block under the pointer: "+" adds a block below it,
 * and the grip drags the block to another place, with a line where it would land, or, pressed
 * without dragging, opens the block's menu. Blocks are segments of one editor, so the drag is
 * interact list's `drag` over `segmentGaps`, and the block moves once its container's order says so.
 */
import { createSignal, For, onCleanup, onMount, Show, type JSX } from "solid-js";
import type { EditorView } from "@codemirror/view";
import type { EditorState } from "@codemirror/state";
import { segmentGaps } from "@pterror/interact-editor";
import { cell, drag, edgeScroll } from "@pterror/interact-list";
import { createMenu } from "../menu.ts";

/** A segment of the document: a block's key, and where its text is. */
export interface Segment {
  key: string;
  from: number;
  to: number;
}

/** A type a block can be turned into. */
export interface Turning {
  label: string;
  icon: string;
  turn: (text: string, before: string) => { text: string; cursor: number };
}

export interface BlockHandleProps {
  view: EditorView;
  /** The segments in a state, in order. */
  of: (state: EditorState) => readonly Segment[];
  /** Hears the segments' keys change. */
  drawn: { watch: (listener: () => void) => () => void };
  /** The key held while it is dragged, moved off it if its segment goes. */
  held: { get: () => string | undefined; set: (key: string | undefined) => void; watch: (listener: () => void) => () => void };
  /** Moves a block, answering whether its container's order took it. */
  reorder: (key: string, target: string, after: boolean) => Promise<boolean>;
  add: (key: string) => void;
  duplicate: (key: string) => void;
  remove: (key: string) => void;
  turn: (key: string, to: Turning) => void;
  turnings: readonly Turning[];
  /** Marks the block being dragged, or none. */
  dragging: (key: string | undefined) => void;
  /** What the handle is placed in, around the editor. */
  frame: HTMLElement;
  icon: (meaning: string, label?: string) => JSX.Element;
}

/** Where something is drawn in the frame, in px from its top and left. */
interface At {
  top: number;
  left: number;
}

/** The nearest ancestor that scrolls vertically, across shadow roots. */
function scrollerOf(el: Element): Element {
  for (let at: Node | null = el.parentNode; at !== null; at = at instanceof ShadowRoot ? at.host : at.parentNode) {
    if (at instanceof Element && /(auto|scroll)/.test(getComputedStyle(at).overflowY) && at.scrollHeight > at.clientHeight) return at;
  }
  return el.ownerDocument.scrollingElement ?? el.ownerDocument.documentElement;
}

export function BlockHandle(props: BlockHandleProps) {
  const { view, frame } = props;
  const [hovered, setHovered] = createSignal<{ key: string; top: number } | null>(null);
  const [line, setLine] = createSignal<number | null>(null);
  const [ghost, setGhost] = createSignal<{ at: At; text: string } | null>(null);
  const menu = createMenu<HTMLButtonElement, HTMLMenuElement>();
  const turnMenu = createMenu<HTMLButtonElement, HTMLMenuElement>("right");
  const active = cell(false);
  let grip!: HTMLButtonElement;

  const segment = (key: string) => props.of(view.state).find((s) => s.key === key);
  const frameTop = () => frame.getBoundingClientRect().top;

  /** The block at a height in the viewport, and the top of its first line in the frame. */
  const blockAt = (y: number) => {
    const pos = view.lineBlockAtHeight(y - view.documentTop).from;
    const found = props.of(view.state).find((s) => s.from <= pos && pos <= s.to);
    if (found === undefined) return null;
    const first = view.coordsAtPos(found.from, 1);
    const block = view.lineBlockAt(found.from);
    return { key: found.key, top: (first === null ? view.documentTop + block.top : (first.top + first.bottom) / 2) - frameTop() };
  };

  /** The height in the viewport midway between a block and the one before or after it, or at its edge where it has none. */
  const gapAt = (key: string, after: boolean) => {
    const all = props.of(view.state);
    const i = all.findIndex((s) => s.key === key) + (after ? 1 : 0);
    const below = all[i];
    const above = all[i - 1];
    const textTop = (s: Segment) => view.coordsAtPos(s.from, 1)?.top ?? view.documentTop + view.lineBlockAt(s.from).top;
    const bottom = (s: Segment) => view.documentTop + view.lineBlockAt(s.to).bottom;
    if (above === undefined) return below === undefined ? 0 : textTop(below) - 2;
    return below === undefined ? bottom(above) + 2 : (bottom(above) + textTop(below)) / 2;
  };

  const settled = () => !active.get() && !menu.open();
  const onMove = (e: PointerEvent) => {
    if (settled()) setHovered(blockAt(e.clientY));
  };
  const onLeave = () => {
    if (settled()) setHovered(null);
  };
  const onKey = () => {
    if (settled()) setHovered(null);
  };

  onMount(() => {
    frame.addEventListener("pointermove", onMove);
    frame.addEventListener("pointerleave", onLeave);
    view.contentDOM.addEventListener("keydown", onKey);
    const gap = segmentGaps({ view, of: props.of });
    const stops = [
      drag<string>({
        element: grip,
        drawn: props.drawn,
        held: props.held,
        itemOf: (target) => {
          const h = hovered();
          return h !== null && target instanceof Node && grip.contains(target) ? { key: h.key } : undefined;
        },
        gap,
        reorder: (key, target, after) => props.reorder(key, target, after),
        showing: (at, motion) => {
          const moving = motion.phase === "moving";
          active.set(moving);
          props.dragging(moving ? motion.key : undefined);
          if (!moving) {
            setLine(null);
            setGhost(null);
            if (motion.phase === "ended") setHovered(null);
            return;
          }
          const rect = frame.getBoundingClientRect();
          const s = segment(motion.key);
          setGhost(s === undefined ? null : { at: { top: motion.point.y - rect.top, left: motion.point.x - rect.left }, text: view.state.sliceDoc(s.from, s.to) });
          setLine(at === undefined ? null : gapAt(at.target, at.after) - rect.top);
        },
      }),
      edgeScroll({ element: frame, scrollBy: (px) => { scrollerOf(frame).scrollBy(0, px); }, active }),
    ];
    onCleanup(() => {
      for (const stop of stops) stop();
      frame.removeEventListener("pointermove", onMove);
      frame.removeEventListener("pointerleave", onLeave);
      view.contentDOM.removeEventListener("keydown", onKey);
    });
  });

  const acting = (run: (key: string) => void) => () => {
    const h = hovered();
    turnMenu.set(false);
    menu.set(false);
    setHovered(null);
    if (h !== null) run(h.key);
  };

  return (
    <>
      <div class="block-handle" data-state={hovered() === null ? "hidden" : "shown"} style={{ top: `${String(hovered()?.top ?? 0)}px` }}>
        <button type="button" class="block-handle-add" aria-label="Add a block below" tabIndex={-1} onClick={acting(props.add)}>
          {props.icon("add")}
        </button>
        <button ref={(el) => { grip = el; menu.button(el); }} type="button" class="block-handle-grip" aria-label="Drag to move, or open the block's menu" aria-haspopup="menu" aria-expanded={menu.open()} tabIndex={-1} onClick={() => { menu.toggle(); }}>
          {props.icon("drag-handle")}
        </button>
      </div>
      <menu ref={menu.panel} popover="manual" class="block-menu" role="menu" aria-label="Block" data-surface="menu" data-state={menu.open() ? "open" : "closed"}>
        <Show when={props.turnings.length > 0}>
          <li role="none">
            <button ref={turnMenu.button} type="button" role="menuitem" data-menu="turn-into" aria-haspopup="menu" aria-expanded={turnMenu.open()} onClick={() => { turnMenu.toggle(); }} onPointerEnter={() => { turnMenu.set(true); }}>
              {props.icon("turn-into")} Turn into {props.icon("chevron-right")}
            </button>
            <menu ref={turnMenu.panel} popover="manual" class="block-menu block-turn-into" role="menu" aria-label="Turn into" data-surface="menu" data-state={turnMenu.open() ? "open" : "closed"}>
              <For each={props.turnings}>
                {(t) => (
                  <li role="none">
                    <button type="button" role="menuitem" data-turn={t.label} onClick={acting((key) => { props.turn(key, t); })}>
                      {props.icon(t.icon)} {t.label}
                    </button>
                  </li>
                )}
              </For>
            </menu>
          </li>
          <li role="separator" />
        </Show>
        <li role="none">
          <button type="button" role="menuitem" data-menu="duplicate" onClick={acting(props.duplicate)}>
            {props.icon("duplicate")} Duplicate
          </button>
        </li>
        <li role="none">
          <button type="button" role="menuitem" data-menu="delete" onClick={acting(props.remove)}>
            {props.icon("trash")} Delete
          </button>
        </li>
      </menu>
      <Show when={line()}>{(y) => <div class="block-drop" style={{ top: `${String(y())}px` }} />}</Show>
      <Show when={ghost()}>
        {(g) => (
          <div class="block-ghost" aria-hidden="true" style={{ top: `${String(g().at.top)}px`, left: `${String(g().at.left)}px` }}>
            {g().text}
          </div>
        )}
      </Show>
    </>
  );
}
