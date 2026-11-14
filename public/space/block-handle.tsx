/**
 * The handle notes apps show at the left of the block under the pointer: "+" adds a block below it,
 * and the grip drags the block to another place, with a line where it would land, or, pressed
 * without dragging, opens the block's menu beside it: a search over its actions, Turn into, Duplicate,
 * Move to (a page picked by its title) and Delete. Blocks are segments of one editor, so the drag is
 * interact list's `drag` over `segmentGaps`, and the block moves once its container's order says so.
 */
import { createEffect, createMemo, createSignal, For, on, onCleanup, onMount, Show, type JSX } from "solid-js";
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
  type: string;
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
  /** Moves a block to the end of another page. */
  move: (key: string, page: string) => Promise<void>;
  /** A block's type. */
  typeOf: (key: string) => string;
  turnings: readonly Turning[];
  /** Pages a block can be moved to whose title holds `text`, best first. */
  pages: (text: string) => Promise<readonly { id: string; title: string }[]>;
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

/** One of the menu's actions, as its search lists it. */
interface Entry {
  id: string;
  label: string;
  icon: string;
  run: (key: string) => void;
}

/** The nearest ancestor that scrolls vertically, across shadow roots. */
function scrollerOf(el: Element): Element {
  for (let at: Node | null = el.parentNode; at !== null; at = at instanceof ShadowRoot ? at.host : at.parentNode) {
    if (at instanceof Element && /(auto|scroll)/.test(getComputedStyle(at).overflowY) && at.scrollHeight > at.clientHeight) return at;
  }
  return el.ownerDocument.scrollingElement ?? el.ownerDocument.documentElement;
}

const matches = (label: string, query: string) => label.toLowerCase().includes(query.trim().toLowerCase());

/** Arrow keys move focus among a menu's items, as in a menu. */
function arrowsIn(panel: HTMLElement, e: KeyboardEvent) {
  if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
  const items = [...panel.querySelectorAll<HTMLElement>(":scope > .block-menu-list > li > [role=menuitem]")];
  if (items.length === 0) return;
  e.preventDefault();
  const at = items.findIndex((x) => x === panel.ownerDocument.activeElement || x === (panel.getRootNode() as Document | ShadowRoot).activeElement);
  const next = e.key === "ArrowDown" ? (at + 1) % items.length : at <= 0 ? items.length - 1 : at - 1;
  items[next]?.focus();
}

export function BlockHandle(props: BlockHandleProps) {
  const { view, frame } = props;
  const [hovered, setHovered] = createSignal<{ key: string; top: number } | null>(null);
  const [line, setLine] = createSignal<number | null>(null);
  const [ghost, setGhost] = createSignal<{ at: At; text: string } | null>(null);
  const menu = createMenu("left");
  const turnMenu = createMenu<HTMLButtonElement, HTMLMenuElement>("right");
  const [query, setQuery] = createSignal("");
  const [moving, setMoving] = createSignal(false);
  const [found, setFound] = createSignal<readonly { id: string; title: string }[]>([]);
  const active = cell(false);
  let grip!: HTMLButtonElement;
  let panel!: HTMLElement;
  let search!: HTMLInputElement;
  /** Where the pointer pressed the grip, from the block's text's top left, so the ghost keeps the block where it was taken. */
  let grab: At = { top: 0, left: 0 };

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
  const onPress = (e: PointerEvent) => {
    const h = hovered();
    const s = h === null ? undefined : segment(h.key);
    const at = s === undefined ? null : view.coordsAtPos(s.from, 1);
    const rect = view.contentDOM.getBoundingClientRect();
    grab = at === null ? { top: 0, left: 0 } : { top: e.clientY - at.top, left: e.clientX - rect.left };
  };

  onMount(() => {
    frame.addEventListener("pointermove", onMove);
    frame.addEventListener("pointerleave", onLeave);
    view.contentDOM.addEventListener("keydown", onKey);
    grip.addEventListener("pointerdown", onPress);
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
          const dragging = motion.phase === "moving";
          active.set(dragging);
          props.dragging(dragging ? motion.key : undefined);
          if (!dragging) {
            setLine(null);
            setGhost(null);
            if (motion.phase === "ended") setHovered(null);
            return;
          }
          const rect = frame.getBoundingClientRect();
          const s = segment(motion.key);
          setGhost(s === undefined ? null : { at: { top: motion.point.y - rect.top - grab.top, left: motion.point.x - rect.left - grab.left }, text: view.state.sliceDoc(s.from, s.to) });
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
      grip.removeEventListener("pointerdown", onPress);
    });
  });

  createEffect(on(menu.open, (open) => {
    // The search takes focus once `focusWhen` has given it to the panel, in a microtask.
    if (open) {
      setTimeout(() => { search.focus(); });
      return;
    }
    setQuery("");
    setMoving(false);
    turnMenu.set(false);
  }, { defer: true }));

  /** Pages for Move to, as the latest question about them answers. */
  let asked = 0;
  createEffect(on([moving, query], ([m, q]) => {
    if (!m) return;
    const mine = ++asked;
    void props.pages(q).then((pages) => {
      if (mine === asked) setFound(pages);
    });
  }));

  const acting = (run: (key: string) => void) => () => {
    const h = hovered();
    turnMenu.set(false);
    menu.set(false);
    setHovered(null);
    if (h !== null) run(h.key);
  };

  const actions: Entry[] = [
    { id: "duplicate", label: "Duplicate", icon: "duplicate", run: (key) => { props.duplicate(key); } },
    { id: "move-to", label: "Move to", icon: "move-to", run: () => undefined },
    { id: "delete", label: "Delete", icon: "trash", run: (key) => { props.remove(key); } },
  ];
  const typeLabel = () => {
    const h = hovered();
    const type = h === null ? undefined : props.typeOf(h.key);
    return props.turnings.find((t) => t.type === type)?.label ?? "Text";
  };
  const searching = () => query().trim() !== "";
  const foundActions = createMemo(() => actions.filter((a) => matches(a.label, query())));
  const foundTurnings = createMemo(() => props.turnings.filter((t) => matches(t.label, query()) || matches(`Turn into ${t.label}`, query())));

  const startMoving = () => {
    setQuery("");
    setMoving(true);
    turnMenu.set(false);
    queueMicrotask(() => { search.focus(); });
  };
  const choose = (a: Entry) => (a.id === "move-to" ? startMoving : acting(a.run));
  const first = () => {
    if (moving()) {
      const page = found()[0];
      if (page !== undefined) acting((key) => void props.move(key, page.id))();
      return;
    }
    const a = foundActions()[0];
    const t = foundTurnings()[0];
    if (a !== undefined) choose(a)();
    else if (t !== undefined) acting((key) => { props.turn(key, t); })();
  };

  const item = (a: Entry) => (
    <li role="none">
      <button type="button" role="menuitem" data-menu={a.id} onClick={choose(a)}>
        {props.icon(a.icon)} {a.label}
      </button>
    </li>
  );
  const turnItem = (t: Turning) => (
    <li role="none">
      <button type="button" role="menuitem" data-turn={t.label} aria-current={t.type === props.typeOf(hovered()?.key ?? "") ? "true" : undefined} onClick={acting((key) => { props.turn(key, t); })}>
        {props.icon(t.icon)} {t.label}
      </button>
    </li>
  );

  return (
    <>
      <div class="block-handle" data-state={hovered() === null ? "hidden" : "shown"} style={{ top: `${String(hovered()?.top ?? 0)}px` }}>
        <button type="button" class="block-handle-add" aria-label="Add a block below" tabIndex={-1} onClick={acting(props.add)}>
          {props.icon("add")}
        </button>
        <button ref={(el) => { grip = el; menu.button(el); }} type="button" class="block-handle-grip" aria-label="Drag to move, or open the block's menu" aria-haspopup="dialog" aria-expanded={menu.open()} tabIndex={-1} onClick={() => { menu.toggle(); }}>
          {props.icon("drag-handle")}
        </button>
      </div>
      <div ref={(el) => { panel = el; menu.panel(el); }} popover="manual" class="block-menu" role="dialog" aria-label={moving() ? "Move to" : "Block"} data-surface="menu" data-state={menu.open() ? "open" : "closed"} data-view={moving() ? "move-to" : "actions"} onKeyDown={(e) => { arrowsIn(panel, e); }}>
        <input
          ref={search}
          type="search"
          class="block-menu-search"
          aria-label={moving() ? "Move block to" : "Search actions"}
          placeholder={moving() ? "Move block to…" : "Search actions…"}
          value={query()}
          onInput={(e) => { setQuery(e.currentTarget.value); }}
          onKeyDown={(e) => {
            if (e.key !== "Enter") return;
            e.preventDefault();
            first();
          }}
        />
        <Show
          when={!moving()}
          fallback={
            <Show when={found().length > 0} fallback={<p class="block-menu-empty">No pages</p>}>
              <p class="block-menu-section">Pages</p>
              <ul class="block-menu-list" role="menu" aria-label="Pages">
                <For each={found()}>
                  {(p) => (
                    <li role="none">
                      <button type="button" role="menuitem" data-page={p.id} onClick={acting((key) => void props.move(key, p.id))}>
                        {props.icon("file")} {p.title}
                      </button>
                    </li>
                  )}
                </For>
              </ul>
            </Show>
          }
        >
          <Show
            when={!searching()}
            fallback={
              <>
                <Show when={foundActions().length > 0}>
                  <ul class="block-menu-list" role="menu" aria-label="Actions">
                    <For each={foundActions()}>{item}</For>
                  </ul>
                </Show>
                <Show when={foundTurnings().length > 0}>
                  <p class="block-menu-section">Turn into</p>
                  <ul class="block-menu-list" role="menu" aria-label="Turn into">
                    <For each={foundTurnings()}>{turnItem}</For>
                  </ul>
                </Show>
                <Show when={foundActions().length === 0 && foundTurnings().length === 0}>
                  <p class="block-menu-empty">No results</p>
                </Show>
              </>
            }
          >
            <p class="block-menu-section">{typeLabel()}</p>
            <ul class="block-menu-list" role="menu" aria-label="Actions">
              <Show when={props.turnings.length > 0}>
                <li role="none">
                  <button ref={turnMenu.button} type="button" role="menuitem" data-menu="turn-into" aria-haspopup="menu" aria-expanded={turnMenu.open()} onClick={() => { turnMenu.toggle(); }} onPointerEnter={() => { turnMenu.set(true); }}>
                    {props.icon("turn-into")} Turn into {props.icon("chevron-right")}
                  </button>
                  <menu ref={turnMenu.panel} popover="manual" class="block-menu block-turn-into" role="menu" aria-label="Turn into" data-surface="menu" data-state={turnMenu.open() ? "open" : "closed"}>
                    <For each={props.turnings}>{turnItem}</For>
                  </menu>
                </li>
              </Show>
              <For each={actions}>{(a) => <>{a.id === "delete" ? <li role="separator" /> : null}{item(a)}</>}</For>
            </ul>
          </Show>
        </Show>
      </div>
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
