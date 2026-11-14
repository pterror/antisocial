/**
 * Draws a composition's trees: the layout's regions, each a row, a column or a stack of layers,
 * with what each placed module made; and each item with the inside tree. Which modules there are and
 * what they draw is the app's; nothing here knows any module.
 */
import type { ComponentChildren, JSX } from "preact";
import { isRegion, type Entry, type Region } from "../../src/composition.ts";
import { textOf, type Thing } from "../things.ts";
import { Markdown } from "../text/reader.tsx";

/** What one module made: a part of the space where it is placed in the layout, or a part of each item where it is placed inside items. */
export interface Made {
  draw?: () => JSX.Element | null;
  item?: (item: Thing, depth: number) => JSX.Element | null;
}

export interface RegionsProps {
  layout: Region;
  /** What each placed entry made; an entry absent here (it didn't load) is skipped. */
  made: ReadonlyMap<Entry, Made>;
  /** Whether a region with a toggle is shown. */
  shown: (toggle: string) => boolean;
  /** The viewer's settings with text values, for stylesheets to key on (`data-set-roomful-density="compact"`). */
  flags: Readonly<Record<string, string>>;
  /** The composition's preset and module names, for stylesheets to key on. */
  preset: string;
  names: readonly string[];
  kind: string | undefined;
  /** Marks every region and placed entry with its path (`data-path`, `data-entry`), and draws entries that didn't load, for the layout editor. */
  marks?: boolean;
}

const sizeOf = (r: Region) => (r.size === null ? undefined : { "--region-size": `${String(r.size)}px` });

export function Regions(props: RegionsProps) {
  const { layout } = props;
  const flags = Object.fromEntries(Object.entries(props.flags).map(([k, v]) => [`data-set-${k.replace(/[^a-z0-9]+/gi, "-")}`, v]));
  return (
    <div class="space" data-composition={props.preset} data-kind={props.kind} data-modules={props.names.join(" ")} data-region={layout.region} data-dir={layout.dir} data-path={props.marks === true ? "layout" : undefined} data-marks={props.marks === true ? "" : undefined} {...flags}>
      <Children r={layout} p={props} at="layout" />
    </div>
  );
}

function Children(props: { r: Region; p: RegionsProps; at: string }) {
  const marks = props.p.marks === true;
  return (
    <>
      {props.r.children.map((n, i) => {
        const at = `${props.at}/${String(i)}`;
        if (isRegion(n)) return <RegionView key={`r:${n.region}:${String(i)}`} r={n} p={props.p} at={at} />;
        const draw = props.p.made.get(n)?.draw;
        if (!marks) return draw === undefined ? null : <Slot key={`m:${n.module}:${String(i)}`} draw={draw} />;
        return <Marked key={`m:${n.module}:${String(i)}`} at={at} name={n.module} loaded={props.p.made.has(n)}>{draw === undefined ? null : <Slot draw={draw} />}</Marked>;
      })}
    </>
  );
}

/** A placed entry, marked for the layout editor; one that didn't load is drawn as its name, so it can be found and fixed. */
function Marked(props: { at: string; name: string; loaded: boolean; children: ComponentChildren }) {
  if (!props.loaded) return <span class="layout-missing" data-entry={props.at} data-module={props.name}>{props.name}</span>;
  return <div class="layout-entry" data-entry={props.at} data-module={props.name}>{props.children}</div>;
}

function RegionView(props: { r: Region; p: RegionsProps; at: string }) {
  const { r } = props;
  const hidden = r.toggle !== null && !props.p.shown(r.toggle);
  return (
    <div class={`space-${r.region}`} data-region={r.region} data-dir={r.dir} data-sized={r.size === null ? undefined : ""} data-shown={r.toggle === null ? undefined : String(!hidden)} style={sizeOf(r)} inert={hidden} data-path={props.p.marks === true ? props.at : undefined}>
      <Children r={r} p={props.p} at={props.at} />
    </div>
  );
}

function Slot(props: { draw: () => JSX.Element | null }) {
  return props.draw();
}

export interface ItemTree {
  root: Region;
  made: ReadonlyMap<Entry, Made>;
  /** As `RegionsProps.marks`, for the inside of items. */
  marks?: boolean;
}

/** One item, drawn from the inside tree with what each module placed there made. */
export function ItemView(props: { tree: ItemTree; item: Thing; depth: number; focused: boolean }) {
  const { item, depth, tree } = props;
  const marks = tree.marks === true;
  const inside = (r: Region, path: string): (JSX.Element | null)[] =>
    r.children.map((n, i) => {
      const at = `${path}/${String(i)}`;
      if (isRegion(n)) {
        return (
          <div key={`r:${n.region}:${String(i)}`} class={`item-${n.region}`} data-region={n.region} data-dir={n.dir} data-sized={n.size === null ? undefined : ""} style={sizeOf(n)} data-path={marks ? at : undefined}>
            {n.region === "body" && <Body item={item} />}
            {inside(n, at)}
          </div>
        );
      }
      const draw = tree.made.get(n)?.item;
      const slot = draw === undefined ? null : <ItemSlot key={`m:${n.module}:${String(i)}`} draw={draw} item={item} depth={depth} />;
      return marks ? <Marked key={`m:${n.module}:${String(i)}`} at={at} name={n.module} loaded={tree.made.has(n)}>{slot}</Marked> : slot;
    });
  return (
    <article class="item" data-kind={item.kind} data-id={item.id} data-morph={`item:${item.id}`} data-depth={depth} data-state={props.focused ? "focused" : undefined} data-region={tree.root.region} data-dir={tree.root.dir} data-path={marks ? "item" : undefined}>
      {inside(tree.root, "item")}
    </article>
  );
}

function ItemSlot(props: { draw: (item: Thing, depth: number) => JSX.Element | null; item: Thing; depth: number }) {
  return props.draw(props.item, props.depth);
}

/** An item's own words. Drawn for every item at the top of its `body` region; it isn't a module because an item without its text isn't the item. */
function Body(props: { item: Thing }) {
  const text = textOf(props.item);
  if (text === "") return null;
  return <Markdown class="text" text={text} />;
}
