/**
 * What a module is given: the space it's composed into and the shared state of that space's view.
 * A module reads the space through this and acts through the generic actions; it never reaches
 * into another module. Modules meet only through what this names (the target container, the
 * focused item, the order, the open panel).
 */
import type { ComponentChildren, JSX } from "preact";
import type { Composition, ItemRegion, ModuleEntry, ModuleId, Order, Region } from "../../src/composition.ts";
import type { Session, Thing } from "../api.ts";

export interface Me {
  id: string;
  name: string;
  posts: string | null;
  follows: string | null;
  notes: string | null;
}

/** Where a view of the space leads: another space on the same site, a space inside it, an item. */
export interface Links {
  space: (id: string) => string;
  sub: (sub: string) => string;
  focus: (item: string) => string;
  /** Back from a focused item to the list it's in. */
  up: () => string;
}

export interface Ctx {
  s: Session;
  me: Me;
  /** The space as loaded to depth 2. */
  space: Thing;
  /** The container whose items are shown: a chosen channel, a page, or the space itself. */
  target: Thing | null;
  /** The space inside this one that the route chose, before any default. */
  sub: string | null;
  /** The item the route opened on its own, if any. */
  focus: string | null;
  composition: Composition;
  links: Links;
  order: Order;
  setOrder: (o: Order) => void;
  /** The item whose replies are open beside the list. */
  panel: string | null;
  setPanel: (id: string | null) => void;
  /** Draws an item with every item part the composition has; how modules nest items (replies, reposts). */
  Item: (p: { item: Thing; depth: number }) => JSX.Element;
  /** The entry for a module in this composition, if it has one. */
  entry: <K extends ModuleId>(id: K) => Extract<ModuleEntry, { module: K }> | undefined;
}

export interface SpacePart<E> {
  region: Region;
  Part: (p: { ctx: Ctx; o: E }) => JSX.Element | null;
}

export interface ItemPart<E> {
  region: ItemRegion;
  Part: (p: { ctx: Ctx; o: E; item: Thing; depth: number }) => JSX.Element | null;
}

/**
 * A module: behaviour and data, drawn as semantic parts into named regions. A module with neither
 * part still counts: other modules read its entry (`sort` changes the order `feed` uses).
 */
export interface ModuleDef<E> {
  space?: SpacePart<E>[];
  item?: ItemPart<E>[];
  /** Decides which container the space shows; the first module in a composition that has one wins. */
  target?: (ctx: Omit<Ctx, "target" | "Item">, o: E) => string | null;
}

export type Children = ComponentChildren;
