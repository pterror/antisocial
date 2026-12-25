/**
 * Draws a composition's trees: the layout's regions, each a row, a column or a stack of layers,
 * with what each placed module made; and each item with the inside tree. Which modules there are and
 * what they draw is the app's; nothing here knows any module.
 */
import { createSignal, For, Show, type JSX } from "solid-js";
import { Dynamic } from "solid-js/web";
import { isRegion, type Entry, type Landmark, type Node, type Region } from "../src/composition.ts";
import type { Row } from "../client/index.ts";
import { Markdown, type Overlay } from "../public/text/reader.tsx";
import { kindOf, words } from "./item.ts";

/** What one module made: a part of the space where it is placed in the layout, or a part of each item where it is placed inside items. */
export interface Made {
  draw?: () => JSX.Element;
  item?: (row: Row, depth: number) => JSX.Element;
  /** Ranges this module draws over every item's own words: mentions, custom emoji. */
  text?: Overlay;
}

export interface RegionsProps {
  layout: Region;
  /** What each placed entry made; an entry absent here (it didn't load) is skipped. */
  made: ReadonlyMap<Entry, Made>;
  /** Whether a region with a toggle is shown. */
  shown: (toggle: string, hidden: boolean) => boolean;
  /** The viewer's settings with text values, for stylesheets to key on (`data-set-roomful-density="compact"`). */
  flags: Readonly<Record<string, string>>;
  /** The composition's preset and module names, for stylesheets to key on. */
  preset: string;
  names: readonly string[];
  kind: string | undefined;
  /** Marks every region and placed entry with its path (`data-path`, `data-entry`), and draws entries that didn't load, for the layout editor. */
  marks?: boolean;
}

/**
 * The element a landmark region is drawn as. Its own element, not a role on a `div`: a `header` or
 * `footer` a module draws is a page's banner or contentinfo unless it is inside one of these
 * elements, which a role doesn't change.
 */
const ELEMENT: Readonly<Record<Landmark, { tag: string; role?: string }>> = {
  main: { tag: "main" },
  navigation: { tag: "nav" },
  complementary: { tag: "aside" },
  region: { tag: "section" },
  search: { tag: "div", role: "search" },
  banner: { tag: "header" },
  contentinfo: { tag: "footer" },
};
const tagOf = (r: Region): string => (r.landmark === undefined ? "div" : ELEMENT[r.landmark].tag);
const roleOf = (r: Region): string | undefined => (r.landmark === undefined ? undefined : ELEMENT[r.landmark].role);

const sizeOf = (r: Region): JSX.CSSProperties | undefined => (r.size === null ? undefined : { "--region-size": `${String(r.size)}px` });

export function Regions(props: RegionsProps) {
  const flags = () => Object.fromEntries(Object.entries(props.flags).map(([k, v]) => [`data-set-${k.replace(/[^a-z0-9]+/gi, "-")}`, v]));
  return (
    <Dynamic component={tagOf(props.layout)} class="space" data-composition={props.preset} data-kind={props.kind} data-modules={props.names.join(" ")} data-region={props.layout.region} data-dir={props.layout.dir} data-path={props.marks === true ? "layout" : undefined} data-marks={props.marks === true ? "" : undefined} role={roleOf(props.layout)} aria-label={props.layout.landmark === undefined ? undefined : props.layout.label} {...flags()}>
      <Show when={props.layout.dir === "tabs"} fallback={<Children r={props.layout} p={props} at="layout" />}>
        <Tabs r={props.layout} p={props} at="layout" />
      </Show>
    </Dynamic>
  );
}

function Children(props: { r: Region; p: RegionsProps; at: string }) {
  return (
    <For each={props.r.children}>
      {(n, i) => {
        const at = `${props.at}/${String(i())}`;
        if (isRegion(n)) return <RegionView r={n} p={props.p} at={at} />;
        return <Placed n={n} at={at} made={props.p.made} marks={props.p.marks === true} draw={(m) => m.draw?.()} />;
      }}
    </For>
  );
}

/** A placed entry: what its module made, marked for the layout editor while it's open; one that didn't load is then drawn as its name, so it can be found and fixed. */
function Placed(props: { n: Entry; at: string; made: ReadonlyMap<Entry, Made>; marks: boolean; draw: (m: Made) => JSX.Element }) {
  const made = () => props.made.get(props.n);
  const drawn = () => {
    const m = made();
    return m === undefined ? null : props.draw(m);
  };
  return (
    <Show when={props.marks} fallback={drawn()}>
      <Show
        when={made() !== undefined}
        fallback={
          <span class="layout-missing" data-entry={props.at} data-module={props.n.module}>
            {props.n.module}
          </span>
        }
      >
        <div class="layout-entry" data-entry={props.at} data-module={props.n.module}>
          {drawn()}
        </div>
      </Show>
    </Show>
  );
}

/** A child region of a `tabs` region: the id of its tab and whether it's the one shown. */
interface Panel {
  tab: string;
  id: string;
  shown: boolean;
}

function RegionView(props: { r: Region; p: RegionsProps; at: string; panel?: Panel }) {
  const hidden = () => (props.r.toggle !== null && !props.p.shown(props.r.toggle, props.r.hidden === true)) || props.panel?.shown === false;
  return (
    <Dynamic
      component={props.panel === undefined ? tagOf(props.r) : "div"}
      class={`space-${props.r.region}`}
      data-region={props.r.region}
      data-dir={props.r.dir}
      data-sized={props.r.size === null ? undefined : ""}
      data-shown={props.r.toggle === null && props.panel === undefined ? undefined : String(!hidden())}
      style={sizeOf(props.r)}
      inert={hidden()}
      data-path={props.p.marks === true ? props.at : undefined}
      id={props.panel?.id}
      role={props.panel === undefined ? roleOf(props.r) : "tabpanel"}
      aria-labelledby={props.panel?.tab}
      aria-label={props.panel === undefined && props.r.landmark !== undefined ? props.r.label : undefined}
    >
      <Show when={props.r.dir === "tabs"} fallback={<Children r={props.r} p={props.p} at={props.at} />}>
        <Tabs r={props.r} p={props.p} at={props.at} />
      </Show>
    </Dynamic>
  );
}

/**
 * A `tabs` region: a list of tabs, one for each child region by its label, over the child regions,
 * of which only the chosen one is shown (the others stay made, hidden, so what they hold is kept).
 * Entries placed in it directly are drawn under the tabs whichever is chosen. The choice lasts while
 * the space is drawn; the first is chosen at the start.
 */
function Tabs(props: { r: Region; p: RegionsProps; at: string }) {
  const [chosen, setChosen] = createSignal(0);
  const regions = () => props.r.children.flatMap((n, i) => (isRegion(n) ? [{ n, i }] : []));
  const key = (i: number) => `${props.at}/${String(i)}`.replace(/[^a-z0-9]+/gi, "-");
  const buttons: HTMLButtonElement[] = [];
  const move = (by: number) => {
    const count = regions().length;
    if (count === 0) return;
    const next = (chosen() + by + count) % count;
    setChosen(next);
    buttons[next]?.focus();
  };
  return (
    <>
      <div
        class="tabs"
        role="tablist"
        onKeyDown={(e) => {
          const by = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
          if (by === 0) return;
          e.preventDefault();
          move(by);
        }}
      >
        <For each={regions()}>
          {(c, k) => (
            <button ref={(el) => (buttons[k()] = el)} type="button" role="tab" class="tab" id={`tab${key(c.i)}`} aria-controls={`panel${key(c.i)}`} aria-selected={chosen() === k()} tabIndex={chosen() === k() ? 0 : -1} onClick={() => setChosen(k())}>
              {c.n.label ?? c.n.region}
            </button>
          )}
        </For>
      </div>
      <For each={props.r.children}>
        {(n, i) => {
          const at = `${props.at}/${String(i())}`;
          if (!isRegion(n)) return <Placed n={n} at={at} made={props.p.made} marks={props.p.marks === true} draw={(m) => m.draw?.()} />;
          const k = () => regions().findIndex((c) => c.n === n);
          return <RegionView r={n} p={props.p} at={at} panel={{ tab: `tab${key(i())}`, id: `panel${key(i())}`, shown: chosen() === k() }} />;
        }}
      </For>
    </>
  );
}

export interface ItemTree {
  root: Region;
  made: ReadonlyMap<Entry, Made>;
  /** As `RegionsProps.marks`, for the inside of items. */
  marks?: boolean;
  /** What modules draw over items' words. */
  overlays: readonly Overlay[];
  /** The viewer, so an item they wrote is marked theirs (`data-mine`: a chat's own bubbles). */
  me: string;
  /** Whether what someone wrote is folded away for the viewer, who muted them. */
  muted: (row: Row) => boolean;
  /** Takes an item back that hasn't been sent, while that can be; null when it can't. */
  takeBack: (row: Row) => (() => void) | null;
}

/** One item, drawn from the inside tree with what each module placed there made. */
export function ItemView(props: { tree: ItemTree; row: Row; depth: number; focused: boolean }) {
  const mine = () => props.row.item?.author === props.tree.me;
  const muted = () => props.tree.muted(props.row);
  const marks = () => props.tree.marks === true;
  const states = (): Readonly<Record<string, boolean>> => ({ focused: props.focused, mine: mine(), muted: muted() });
  const drawn = (r: Region) => Object.entries(r.when ?? {}).every(([state, wanted]) => (states()[state] ?? false) === wanted);
  const inside = (r: Region, path: string): JSX.Element => (
    <For each={r.children}>
      {(n: Node, i) => {
        const at = `${path}/${String(i())}`;
        if (isRegion(n)) {
          return (
            <Show when={drawn(n)}>
            <div class={`item-${n.region}`} data-region={n.region} data-dir={n.dir} data-sized={n.size === null ? undefined : ""} style={sizeOf(n)} data-path={marks() ? at : undefined}>
              {n.region === "body" && <Body text={words(props.row.item)} overlays={props.tree.overlays} />}
              {inside(n, at)}
              {n.region === "body" && (
                <Show when={props.tree.takeBack(props.row)}>
                  {(back) => (
                    <p class="item-waiting">
                      Not sent yet{" "}
                      <button type="button" class="item-take-back" onClick={() => { back()(); }}>
                        Discard
                      </button>
                    </p>
                  )}
                </Show>
              )}
            </div>
            </Show>
          );
        }
        return <Placed n={n} at={at} made={props.tree.made} marks={marks()} draw={(m) => m.item?.(props.row, props.depth)} />;
      }}
    </For>
  );
  return (
    <article class="item" data-kind={kindOf(props.row.item)} data-id={props.row.thing} data-muted={muted() ? "" : undefined} data-mine={mine() ? "" : undefined} data-waiting={props.row.waiting === undefined ? undefined : ""} data-morph={`item:${props.row.thing}`} data-depth={props.depth} data-state={props.focused ? "focused" : undefined} data-region={props.tree.root.region} data-dir={props.tree.root.dir} data-path={marks() ? "item" : undefined}>
      {inside(props.tree.root, "item")}
    </article>
  );
}

/** An item's own words. Drawn for every item at the top of its `body` region; it isn't a module because an item without its text isn't the item. */
function Body(props: { text: string; overlays: readonly Overlay[] }) {
  return (
    <Show when={props.text !== ""}>
      <Markdown class="text" text={props.text} overlays={props.overlays} />
    </Show>
  );
}
