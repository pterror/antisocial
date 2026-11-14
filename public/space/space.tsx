/**
 * Draws a composition's trees: the layout's regions, each a row, a column or a stack of layers,
 * with what each placed module made; and each item with the inside tree. Which modules there are and
 * what they draw is the app's; nothing here knows any module.
 */
import { For, Show, type JSX } from "solid-js";
import { isRegion, type Entry, type Node, type Region } from "../../src/composition.ts";
import { textOf, type Thing } from "../things.ts";
import { Markdown, type Overlay } from "../text/reader.tsx";

/** What one module made: a part of the space where it is placed in the layout, or a part of each item where it is placed inside items. */
export interface Made {
  draw?: () => JSX.Element;
  /** `via`: the item that includes this one, when it is drawn in that item's place (see `inclusion` in things.ts). */
  item?: (item: Thing, depth: number, via: Thing | null) => JSX.Element;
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

const sizeOf = (r: Region): JSX.CSSProperties | undefined => (r.size === null ? undefined : { "--region-size": `${String(r.size)}px` });

export function Regions(props: RegionsProps) {
  const flags = () => Object.fromEntries(Object.entries(props.flags).map(([k, v]) => [`data-set-${k.replace(/[^a-z0-9]+/gi, "-")}`, v]));
  return (
    <div class="space" data-composition={props.preset} data-kind={props.kind} data-modules={props.names.join(" ")} data-region={props.layout.region} data-dir={props.layout.dir} data-path={props.marks === true ? "layout" : undefined} data-marks={props.marks === true ? "" : undefined} {...flags()}>
      <Children r={props.layout} p={props} at="layout" />
    </div>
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

function RegionView(props: { r: Region; p: RegionsProps; at: string }) {
  const hidden = () => props.r.toggle !== null && !props.p.shown(props.r.toggle, props.r.hidden === true);
  return (
    <div class={`space-${props.r.region}`} data-region={props.r.region} data-dir={props.r.dir} data-sized={props.r.size === null ? undefined : ""} data-shown={props.r.toggle === null ? undefined : String(!hidden())} style={sizeOf(props.r)} inert={hidden()} data-path={props.p.marks === true ? props.at : undefined}>
      <Children r={props.r} p={props.p} at={props.at} />
    </div>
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
}

/** One item, drawn from the inside tree with what each module placed there made. */
export function ItemView(props: { tree: ItemTree; item: Thing; depth: number; focused: boolean; via: Thing | null }) {
  const marks = () => props.tree.marks === true;
  const inside = (r: Region, path: string): JSX.Element => (
    <For each={r.children}>
      {(n: Node, i) => {
        const at = `${path}/${String(i())}`;
        if (isRegion(n)) {
          return (
            <div class={`item-${n.region}`} data-region={n.region} data-dir={n.dir} data-sized={n.size === null ? undefined : ""} style={sizeOf(n)} data-path={marks() ? at : undefined}>
              {n.region === "body" && <Body item={props.item} overlays={props.tree.overlays} />}
              {inside(n, at)}
            </div>
          );
        }
        return <Placed n={n} at={at} made={props.tree.made} marks={marks()} draw={(m) => m.item?.(props.item, props.depth, props.via)} />;
      }}
    </For>
  );
  return (
    <article class="item" data-kind={props.item.kind} data-id={props.item.id} data-muted={props.item.muted === true ? "" : undefined} data-mine={props.item.owner?.id === props.tree.me ? "" : undefined} data-morph={`item:${props.item.id}`} data-depth={props.depth} data-via={props.via?.id} data-state={props.focused ? "focused" : undefined} data-region={props.tree.root.region} data-dir={props.tree.root.dir} data-path={marks() ? "item" : undefined}>
      {inside(props.tree.root, "item")}
    </article>
  );
}

/** An item's own words. Drawn for every item at the top of its `body` region; it isn't a module because an item without its text isn't the item. */
function Body(props: { item: Thing; overlays: readonly Overlay[] }) {
  return (
    <Show when={textOf(props.item) !== ""}>
      <Markdown class="text" text={textOf(props.item)} overlays={props.overlays} />
    </Show>
  );
}
