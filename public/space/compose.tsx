/**
 * The app's edge for spaces: loading a stored composition through a table of modules, making each
 * module with the values the app hands it, and drawing what they made where the composition places
 * them. Modules never see the table or each other; only the wiring in the table does.
 */
import type { JSX } from "preact";
import { useContext, useMemo, useState } from "preact/hooks";
import type { Json } from "../../src/actions.ts";
import type { Answered } from "../failure.tsx";
import type { SearchFilters } from "../../src/search.ts";
import { decodeComposition, entriesOf, PRESETS, withFlatPatch, type Composition, type Decoded, type Entry, type Place, type PresetName } from "../../src/composition.ts";
import { FirstReadsContext, useThing, world, type Loaded as Answer, type Session, type World } from "../api.ts";
import type { Commands } from "../commands.ts";
import { editorKeys } from "../keys.ts";
import type { EditorCommands } from "../text/editor.tsx";
import type { Thing } from "../things.ts";
import { go } from "../urls.ts";
import { Closed } from "../common.tsx";
import { Bad, type Obj } from "./options.ts";
import { ItemView, Regions, type ItemTree, type Made } from "./space.tsx";
import { motion, type AppMotion } from "../motion/index.ts";

export interface Me {
  id: string;
  name: string;
  posts: string | null;
  follows: string | null;
  notes: string | null;
}

/** Where a view of the space leads: another space on the same site, a space inside it, an item, a person, a named page of the site. */
export interface Links {
  space: (id: string) => string;
  sub: (sub: string) => string;
  focus: (item: string) => string;
  /** Back from a focused item to the list it's in. */
  up: () => string;
  /** A person's profile on this site, or null where the site has no profile page (its profile is a card). */
  person: (id: string) => string | null;
  /** A page of the site by name (`home`, `explore`, `notifications`, …), or null where it has none. */
  named: (name: string) => string | null;
}

type Order = "newest" | "oldest" | "hot" | "top";

/** A surface opened over the space: what it shows, about which thing, and the box it opened from (viewport px). */
export interface Opened {
  what: string;
  id: string;
  from: { x: number; y: number; w: number; h: number } | null;
}

/** A cell the app keeps and a module reads and sets. */
export interface Cell<T> {
  get: () => T;
  set: (v: T) => void;
}

/** The personas this device holds, and switching between them, as the browser's profile switcher does. */
export interface Here {
  beings: readonly { id: string; name: string }[];
  switchTo: (id: string) => void;
}

/** Page-level tools for a space's owner, opened beside the space. */
export interface Tools {
  editLook: (() => void) | null;
  editLayout: (() => void) | null;
}

export type { IconFn } from "../icons/icons.tsx";
import type { IconElementFn, IconFn } from "../icons/icons.tsx";

/**
 * What the app has for a space's modules: what can be read and done as the viewer, the space, the
 * route, the view's own state, the viewer's settings, and its commands.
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
  panel: Cell<string | null>;
  /** The surface open over the space, if any. */
  open: Cell<Opened | null>;
  /** The message being answered by the next one sent. */
  replying: Cell<string | null>;
  /** What the viewer searched for in this view, if anything. */
  query: Cell<{ text: string; filters: SearchFilters } | null>;
  /** The viewer's own setting by key, kept in their prefs. */
  setting: (key: string) => { get: () => Json | undefined; set: (v: Json) => Promise<Answered> };
  here: Here;
  tools: Tools;
  icon: IconFn;
  /** The site's mark. */
  logo: () => JSX.Element | null;
  /** Which of the site's named pages this is, if any. */
  page: string | null;
  /** Which of a list's tabs is shown. */
  tab: Cell<string | null>;
  /** Brings an item drawn in the space into view and marks it; false when it isn't drawn. */
  reveal: (item: string) => boolean;
  drawItem: (item: Thing, depth: number) => JSX.Element;
  motion: AppMotion;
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

export interface Loaded {
  name: string;
  entry: Entry;
  def: object;
  options: unknown;
  target?: (at: At) => string | null;
  make: (app: App, of: Of) => Made;
}

/** A table entry: anything that loads stored options into a module the app can make. */
export interface Wired {
  load: (entry: Entry) => Loaded;
}

export type Table = Readonly<Record<string, Wired>>;

export function module<O>(def: Def<O>): Def<O> & Wired {
  const self: Def<O> & Wired = {
    ...def,
    load(entry) {
      const o = def.decode(entry.options);
      const { target } = def;
      return { name: entry.module, entry, def: self, options: o, ...(target === undefined ? {} : { target: (at: At) => target(o, at) }), make: (app, of) => def.make(o, app, of) };
    },
  };
  return self;
}

/** A problem with one entry of a composition, for the editor to show where it is. */
export interface Problem {
  entry: Entry | null;
  message: string;
}

/** A composition's entries through a table. An entry naming no module in it, or with options that don't decode, is a problem and left out. */
export function load(table: Table, c: Composition): { loaded: Loaded[]; problems: Problem[]; of: Of } {
  const problems: Problem[] = [];
  const loaded: Loaded[] = [];
  for (const e of entriesOf(c)) {
    const wired = Object.hasOwn(table, e.module) ? table[e.module] : undefined;
    if (wired === undefined) {
      problems.push({ entry: e, message: `no module ${e.module}` });
      continue;
    }
    try {
      loaded.push(wired.load(e));
    } catch (err) {
      if (!(err instanceof Bad)) throw err;
      problems.push({ entry: e, message: `${e.module}: ${err.message}` });
    }
  }
  // Loaded keeps `def` as the object it was loaded by, so an entry found by its def has that def's options.
  const of: Of = <O,>(def: Def<O>) => loaded.find((l) => l.def === def)?.options as O | undefined;
  return { loaded, problems, of };
}

export interface Resolved {
  composition: Composition;
  /** The space's own, before the viewer's: what an owner edits. */
  base: Composition;
  problems: Problem[];
}

const problemsOf = (d: Decoded<Composition>): Problem[] => d.problems.map((message) => ({ entry: null, message }));

/** The composition a viewer sees for a space: the viewer's own, else the space's, else its site's preset. Flat stored ones are placed by `place`. */
export function compositionOf(space: Thing, preset: PresetName, own: Json | undefined, place: Place): Resolved {
  const look = space.typed?.kind === "place" || space.typed?.kind === "being" ? space.typed.look : null;
  const stored = decodeComposition(look?.composition ?? undefined, place);
  const base = stored?.value ?? PRESETS[preset];
  const problems = stored === null ? [] : problemsOf(stored);
  if (own === undefined || own === null) return { composition: base, base, problems };
  const mine = typeof own === "object" && !Array.isArray(own) && "layout" in own ? decodeComposition(own, place) : withFlatPatch(base, own, place);
  return { composition: mine?.value ?? base, base, problems: [...problems, ...(mine === null ? [] : problemsOf(mine))] };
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
  settings: Readonly<Record<string, Json>>;
  setSetting: (key: string, value: Json) => Promise<Answered>;
  here: Here;
  tools: Tools;
  icon: IconFn;
  iconElement: IconElementFn;
  logo: () => JSX.Element | null;
  page: string | null;
  /** Mark regions and entries for the layout editor. */
  marks?: boolean;
}

/** A space drawn from its composition, with every module made from what the app hands it. */
export function Composed(props: ComposedProps) {
  const { space, composition, shown } = props;
  const [order, setOrder] = useState<Order | undefined>(undefined);
  const [panelState, setPanelState] = useState<{ in: string | null; item: string | null }>({ in: null, item: null });
  const [open, setOpen] = useState<Opened | null>(null);
  const [replying, setReplying] = useState<string | null>(null);
  const [tab, setTab] = useState<string | null>(null);
  const [query, setQuery] = useState<{ text: string; filters: SearchFilters } | null>(null);
  const reads = useContext(FirstReadsContext);
  const data = useMemo(() => world(props.s, reads), [props.s.device, props.s.as, reads]);
  const editor = useMemo(() => editorKeys(props.commands, props.iconElement), [props.commands, props.iconElement]);
  const { loaded, of } = load(props.table, composition);
  if (shown !== null && !shown.held) return <Closed what="space" />;
  // An open panel belongs to what's shown; showing something else closes it.
  const panel = panelState.in === (shown?.id ?? null) ? panelState.item : null;
  const setPanel = (item: string | null) => {
    setPanelState({ in: shown?.id ?? null, item });
  };

  const made = new Map<Entry, Made>();
  const tree: ItemTree = { root: composition.item, made, marks: props.marks === true };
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
    open: { get: () => open, set: setOpen },
    replying: { get: () => replying, set: setReplying },
    query: { get: () => query, set: setQuery },
    setting: (key) => ({ get: () => props.settings[key], set: (v) => props.setSetting(key, v) }),
    here: props.here,
    tools: props.tools,
    icon: props.icon,
    logo: props.logo,
    page: props.page,
    tab: { get: () => tab, set: setTab },
    reveal,
    motion,
    drawItem: (item, depth) => <ItemView tree={tree} item={item} depth={depth} focused={props.focus === item.id} />,
  };
  for (const l of loaded) made.set(l.entry, l.make(app, of));
  return <Regions layout={composition.layout} made={made} shown={(key) => props.settings[key] !== false} flags={Object.fromEntries(Object.entries(props.settings).filter((e): e is [string, string] => typeof e[1] === "string"))} preset={composition.preset} names={loaded.map((l) => l.name)} kind={space.kind} marks={props.marks === true} />;
}

/** Finds an item drawn in any space on the page, scrolls it into view and marks it for a moment. */
function reveal(item: string): boolean {
  for (const host of document.querySelectorAll(".space-host")) {
    const el = host.shadowRoot?.querySelector(`article.item[data-id="${CSS.escape(item)}"]`);
    if (!(el instanceof HTMLElement)) continue;
    el.scrollIntoView({ block: "center", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
    el.dataset.flash = "";
    setTimeout(() => { delete el.dataset.flash; }, 1600);
    return true;
  }
  return false;
}
