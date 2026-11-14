/**
 * Draws a composition's trees: the layout's regions, each a row, a column or a stack of layers,
 * with what each placed module made; and each item with the inside tree. Which modules there are and
 * what they draw is the app's; nothing here knows any module.
 */
import type { JSX } from "preact";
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
}

const sizeOf = (r: Region) => (r.size === null ? undefined : { "--region-size": `${String(r.size)}px` });

export function Regions(props: RegionsProps) {
  const { layout } = props;
  const flags = Object.fromEntries(Object.entries(props.flags).map(([k, v]) => [`data-set-${k.replace(/[^a-z0-9]+/gi, "-")}`, v]));
  return (
    <div class="space" data-composition={props.preset} data-kind={props.kind} data-modules={props.names.join(" ")} data-region={layout.region} data-dir={layout.dir} {...flags}>
      <Children r={layout} p={props} />
    </div>
  );
}

function Children(props: { r: Region; p: RegionsProps }) {
  return (
    <>
      {props.r.children.map((n, i) => {
        if (isRegion(n)) return <RegionView key={`r:${n.region}:${String(i)}`} r={n} p={props.p} />;
        const draw = props.p.made.get(n)?.draw;
        return draw === undefined ? null : <Slot key={`m:${n.module}:${String(i)}`} draw={draw} />;
      })}
    </>
  );
}

function RegionView(props: { r: Region; p: RegionsProps }) {
  const { r } = props;
  const hidden = r.toggle !== null && !props.p.shown(r.toggle);
  return (
    <div class={`space-${r.region}`} data-region={r.region} data-dir={r.dir} data-sized={r.size === null ? undefined : ""} data-shown={r.toggle === null ? undefined : String(!hidden)} style={sizeOf(r)} inert={hidden}>
      <Children r={r} p={props.p} />
    </div>
  );
}

function Slot(props: { draw: () => JSX.Element | null }) {
  return props.draw();
}

export interface ItemTree {
  root: Region;
  made: ReadonlyMap<Entry, Made>;
}

/** One item, drawn from the inside tree with what each module placed there made. */
export function ItemView(props: { tree: ItemTree; item: Thing; depth: number; focused: boolean }) {
  const { item, depth, tree } = props;
  const inside = (r: Region): (JSX.Element | null)[] =>
    r.children.map((n, i) => {
      if (isRegion(n)) {
        return (
          <div key={`r:${n.region}:${String(i)}`} class={`item-${n.region}`} data-region={n.region} data-dir={n.dir} data-sized={n.size === null ? undefined : ""} style={sizeOf(n)}>
            {n.region === "body" && <Body item={item} />}
            {inside(n)}
          </div>
        );
      }
      const draw = tree.made.get(n)?.item;
      return draw === undefined ? null : <ItemSlot key={`m:${n.module}:${String(i)}`} draw={draw} item={item} depth={depth} />;
    });
  return (
    <article class="item" data-kind={item.kind} data-id={item.id} data-depth={depth} data-state={props.focused ? "focused" : undefined} data-region={tree.root.region} data-dir={tree.root.dir}>
      {inside(tree.root)}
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
