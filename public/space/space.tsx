/**
 * Draws what a space's modules made: each space part into its named region, and each item with the
 * item parts in theirs. Which modules there are and what they draw is the app's; nothing here knows
 * any module.
 */
import type { JSX } from "preact";
import { textOf, type Thing } from "../things.ts";
import { Markdown } from "../text/reader.tsx";

export type Region = "nav" | "header" | "lead" | "items" | "trail" | "aside";
export type ItemRegion = "head" | "body" | "foot" | "side";

export interface SpacePart {
  region: Region;
  draw: () => JSX.Element | null;
}

export interface ItemPart {
  region: ItemRegion;
  draw: (item: Thing, depth: number) => JSX.Element | null;
}

/** What one module made for a space: parts for the space's regions and for each item's. */
export interface Made {
  space?: readonly SpacePart[];
  item?: readonly ItemPart[];
}

const MAIN: Region[] = ["header", "lead", "items", "trail"];
const ITEM_REGIONS: ItemRegion[] = ["head", "side", "body", "foot"];

export interface RegionsProps {
  made: readonly Made[];
  /** The composition's preset and module names, for stylesheets to key on. */
  preset: string;
  names: readonly string[];
  kind: string | undefined;
}

export function Regions(props: RegionsProps) {
  const parts = new Map<Region, { key: string; node: JSX.Element | null }[]>();
  props.made.forEach((m, i) => {
    (m.space ?? []).forEach((part, j) => {
      const list = parts.get(part.region) ?? [];
      list.push({ key: `${String(i)}.${String(j)}`, node: part.draw() });
      parts.set(part.region, list);
    });
  });
  const region = (r: Region) => {
    const list = parts.get(r);
    if (!list) return null;
    return (
      <div key={r} class={`space-${r}`} data-region={r}>
        {list.map((p) => (
          <Slot key={p.key} node={p.node} />
        ))}
      </div>
    );
  };
  return (
    <div class="space" data-composition={props.preset} data-kind={props.kind} data-modules={props.names.join(" ")}>
      {region("nav")}
      <main class="space-main">{MAIN.map(region)}</main>
      {region("aside")}
    </div>
  );
}

function Slot(props: { node: JSX.Element | null }) {
  return props.node;
}

/** One item, with every item part the space's modules made. */
export function ItemView(props: { parts: readonly ItemPart[]; item: Thing; depth: number; focused: boolean }) {
  const { item, depth } = props;
  const byRegion = new Map<ItemRegion, JSX.Element[]>();
  props.parts.forEach((part, i) => {
    const list = byRegion.get(part.region) ?? [];
    list.push(<Slot key={String(i)} node={part.draw(item, depth)} />);
    byRegion.set(part.region, list);
  });
  return (
    <article class="item" data-kind={item.kind} data-id={item.id} data-morph={`item:${item.id}`} data-depth={depth} data-state={props.focused ? "focused" : undefined}>
      {ITEM_REGIONS.map((r) =>
        r === "body" ? (
          <div key={r} class="item-body">
            <Body item={item} />
            {byRegion.get("body")}
          </div>
        ) : byRegion.has(r) ? (
          <div key={r} class={`item-${r}`}>
            {byRegion.get(r)}
          </div>
        ) : null,
      )}
    </article>
  );
}

/** An item's own words. Drawn for every item; it isn't a module because an item without its text isn't the item. */
function Body(props: { item: Thing }) {
  const text = textOf(props.item);
  if (text === "") return null;
  return <Markdown class="text" text={text} />;
}
