/**
 * The app's edge for spaces: loading a stored composition through a table of modules, making each
 * module with the values the app hands it, and drawing what they made. Modules never see the table
 * or each other; only the wiring in the table does.
 */
import type { JSX } from "preact";
import { useMemo, useState } from "preact/hooks";
import { patched, PRESETS, type Composition, type Entry, type Patch, type PresetName } from "../../src/composition.ts";
import { useThing, world, type Loaded as Answer, type Session, type World } from "../api.ts";
import type { Commands } from "../commands.ts";
import { editorKeys } from "../keys.ts";
import type { EditorCommands } from "../text/editor.tsx";
import type { Thing } from "../things.ts";
import { go } from "../urls.ts";
import { Closed } from "../common.tsx";
import { Bad, type Obj } from "./options.ts";
import { ItemView, Regions, type ItemPart, type Made } from "./space.tsx";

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

type Order = "newest" | "oldest" | "hot" | "top";

/**
 * What the app has for a space's modules: what can be read and done as the viewer, the space, the
 * route, the view's own state, and its commands.
 */
export interface App {
  world: World;
  provide: Commands["provide"];
  editor: EditorCommands;
  go: (url: string) => void;
  me: Me;
  space: Thing;
  /** The container whose items are shown: a chosen channel, a page, or the space itself. */
  shown: Thing | null;
  sub: string | null;
  focus: string | null;
  links: Links;
  /** The order chosen in this view, if one was. */
  order: { get: () => Order | undefined; set: (o: Order) => void };
  /** The item whose replies are open beside the list. */
  panel: { get: () => string | null; set: (item: string | null) => void };
  drawItem: (item: Thing, depth: number) => JSX.Element;
}

/** Where the space is, before any module has chosen what it shows. */
export interface At {
  space: Thing;
  sub: string | null;
}

/** The decoded options of another entry in the same composition, by that entry's definition. */
export type Of = <O>(def: Def<O>) => O | undefined;

/**
 * How the app loads and makes one module. `target`, where a module has it, chooses the container the
 * space shows; the first module in a composition that has one decides.
 */
export interface Def<O> {
  decode: (options: Obj) => O;
  target?: (o: O, at: At) => string | null;
  make: (o: O, app: App, of: Of) => Made;
}

interface Loaded {
  name: string;
  def: object;
  options: unknown;
  target?: (at: At) => string | null;
  make: (app: App, of: Of) => Made;
}

/** A table entry: anything that loads stored options into a module the app can make. */
export interface Wired {
  load: (name: string, options: Obj) => Loaded;
}

export type Table = Readonly<Record<string, Wired>>;

export function module<O>(def: Def<O>): Def<O> & Wired {
  const self: Def<O> & Wired = {
    ...def,
    load(name, raw) {
      const o = def.decode(raw);
      const { target } = def;
      return { name, def: self, options: o, ...(target === undefined ? {} : { target: (at: At) => target(o, at) }), make: (app, of) => def.make(o, app, of) };
    },
  };
  return self;
}

/** A composition's entries through a table. An entry naming no module in it, or with options that don't decode, is a problem and left out. */
export function load(table: Table, c: Composition): { loaded: Loaded[]; problems: string[]; of: Of } {
  const problems: string[] = [];
  const loaded: Loaded[] = [];
  c.modules.forEach((e: Entry, i) => {
    const wired = Object.hasOwn(table, e.module) ? table[e.module] : undefined;
    if (wired === undefined) {
      problems.push(`module ${String(i)}: no module ${e.module}`);
      return;
    }
    try {
      loaded.push(wired.load(e.module, e.options));
    } catch (err) {
      if (!(err instanceof Bad)) throw err;
      problems.push(`module ${String(i)}: ${err.message}`);
    }
  });
  // Loaded keeps `def` as the object it was loaded by, so an entry found by its def has that def's options.
  const of: Of = <O,>(def: Def<O>) => loaded.find((l) => l.def === def)?.options as O | undefined;
  return { loaded, problems, of };
}

/** The composition a viewer sees for a space: its own, or its site's preset, with the viewer's patch over it. */
export function compositionOf(space: Thing, preset: PresetName, patch: Patch | null): Composition {
  const look = space.typed?.kind === "place" || space.typed?.kind === "being" ? space.typed.look : null;
  const base: Composition = look?.composition?.value ?? PRESETS[preset];
  return patch === null ? base : patched(base, patch);
}

/**
 * What a space drawn from `composition` shows: the target the first module with one chooses, or the
 * space itself; null when that module chooses nothing. Ready only once that thing has loaded, so the
 * caller can hold what it drew before until the whole next view can be drawn at once.
 */
export function useShown(table: Table, s: Session, space: Thing | null, composition: Composition | null, sub: string | null): Answer<Thing | null> {
  const chooser = space === null || composition === null ? undefined : load(table, composition).loaded.find((l) => l.target !== undefined);
  const targetId = space === null ? null : chooser?.target === undefined ? space.id : chooser.target({ space, sub });
  const target = useThing(s, space === null || targetId === space.id ? null : targetId, 3);
  if (space === null) return { state: "loading" };
  if (targetId === null) return { state: "ready", value: null };
  if (targetId === space.id) return { state: "ready", value: space };
  return target;
}

export interface ComposedProps {
  table: Table;
  s: Session;
  commands: Commands;
  me: Me;
  space: Thing;
  composition: Composition;
  /** What the space shows, from `useShown`. */
  shown: Thing | null;
  sub: string | null;
  focus: string | null;
  links: Links;
}

/** A space drawn from its composition, with every module made from what the app hands it. */
export function Composed(props: ComposedProps) {
  const { space, composition, shown } = props;
  const [order, setOrder] = useState<Order | undefined>(undefined);
  const [panelState, setPanelState] = useState<{ in: string | null; item: string | null }>({ in: null, item: null });
  const data = useMemo(() => world(props.s), [props.s.device, props.s.as]);
  const editor = useMemo(() => editorKeys(props.commands), [props.commands]);
  const { loaded, of } = load(props.table, composition);
  if (shown !== null && !shown.held) return <Closed what="space" />;
  // An open panel belongs to what's shown; showing something else closes it.
  const panel = panelState.in === (shown?.id ?? null) ? panelState.item : null;
  const setPanel = (item: string | null) => {
    setPanelState({ in: shown?.id ?? null, item });
  };

  const itemParts: ItemPart[] = [];
  const app: App = {
    world: data,
    provide: props.commands.provide,
    editor,
    go,
    me: props.me,
    space,
    shown,
    sub: props.sub,
    focus: props.focus,
    links: props.links,
    order: { get: () => order, set: setOrder },
    panel: { get: () => panel, set: setPanel },
    drawItem: (item, depth) => <ItemView parts={itemParts} item={item} depth={depth} focused={props.focus === item.id} />,
  };
  const made = loaded.map((l) => l.make(app, of));
  for (const m of made) itemParts.push(...(m.item ?? []));
  return <Regions made={made} preset={composition.preset} names={loaded.map((l) => l.name)} kind={space.kind} />;
}
